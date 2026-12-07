package ai.trana.companion

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineNemoEncDecCtcModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import java.util.concurrent.Executors
import kotlin.math.abs

/**
 * On-device Hindi speech for the foreman app ("Hey Trana" and the spoken update).
 *
 * Microphone (16 kHz) → Silero VAD v5 (start / end of speech) → AI4Bharat IndicConformer (Hindi, CTC, int8)
 * through sherpa-onnx. Nothing leaves the phone, it works with no network, and there are no system beeps,
 * because the app keeps one microphone stream open instead of restarting Android's recogniser.
 *
 * Events to JavaScript:
 *  - "speech"  {}                 speech started
 *  - "partial" { text }           live transcript while the person is still talking (about every 1.2 s)
 *  - "heard"   { text, ms }       final transcript of one utterance (end = 0.6 s of silence)
 *  - "level"   { level }          microphone level 0..1, about 12 times a second (for the orb)
 *  - "error"   { message }
 *
 * Models are bundled in the APK under assets/voice (scripts/fetch-voice-models.sh).
 */
@CapacitorPlugin(
    name = "TranaEars",
    permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")],
)
class TranaEarsPlugin : Plugin() {
    @Volatile private var recognizer: OfflineRecognizer? = null
    @Volatile private var running = false
    @Volatile private var muted = false
    @Volatile private var loadMs = -1L
    @Volatile private var loadError: String? = null
    private var loop: Thread? = null
    private val decoder = Executors.newSingleThreadExecutor()
    private val loadLock = Any()

    @PluginMethod
    fun status(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("loaded", recognizer != null)
            put("running", running)
            put("loadMs", loadMs)
            put("error", loadError)
            put("model", "ai4bharat/indicconformer-hi (int8, sherpa-onnx)")
        })
    }

    /** Load the model ahead of time (1–3 s), so the first "Hey Trana" is answered at once. */
    @PluginMethod
    fun load(call: PluginCall) {
        Thread {
            val err = ensureLoaded()
            if (err == null) call.resolve(JSObject().put("loadMs", loadMs)) else call.reject(err)
        }.start()
    }

    @PluginMethod
    fun start(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermission")
            return
        }
        startLoop()
        call.resolve()
    }

    @PermissionCallback
    private fun micPermission(call: PluginCall) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) { startLoop(); call.resolve() }
        else call.reject("Microphone permission is off.")
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        running = false
        loop?.join(1500)
        loop = null
        call.resolve()
    }

    /** Mute while the app itself speaks, so it does not hear its own voice. */
    @PluginMethod
    fun mute(call: PluginCall) {
        muted = call.getBoolean("on", true) ?: true
        Log.i(TAG, if (muted) "muted (app speaking)" else "listening")
        call.resolve()
    }

    private fun ensureLoaded(): String? = synchronized(loadLock) {
        if (recognizer != null) return null
        return try {
            val t0 = SystemClock.elapsedRealtime()
            val cfg = OfflineRecognizerConfig(
                featConfig = FeatureConfig(sampleRate = SAMPLE_RATE, featureDim = 80),
                modelConfig = OfflineModelConfig(
                    nemo = OfflineNemoEncDecCtcModelConfig(model = "voice/hi/model.int8.onnx"),
                    tokens = "voice/hi/tokens.txt",
                    numThreads = 4,
                    provider = "cpu",
                    debug = false,
                ),
                decodingMethod = "greedy_search",
            )
            recognizer = OfflineRecognizer(context.assets, cfg)
            loadMs = SystemClock.elapsedRealtime() - t0
            loadError = null
            Log.i(TAG, "IndicConformer loaded in $loadMs ms")
            null
        } catch (t: Throwable) {
            loadError = "Speech model failed to load: ${t.message}"
            Log.e(TAG, loadError!!, t)
            loadError
        }
    }

    private fun transcribe(samples: FloatArray): String {
        val r = recognizer ?: return ""
        val s = r.createStream()
        return try {
            s.acceptWaveform(samples, SAMPLE_RATE)
            r.decode(s)
            r.getResult(s).text.trim()
        } finally {
            s.release()
        }
    }

    private fun startLoop() {
        if (running) return
        running = true
        loop = Thread({ runLoop() }, "trana-ears").also { it.start() }
    }

    @SuppressLint("MissingPermission")
    private fun runLoop() {
        ensureLoaded()?.let { emitError(it); running = false; return }
        val vad = try {
            Vad(
                context.assets,
                VadModelConfig(
                    sileroVadModelConfig = SileroVadModelConfig(
                        model = "voice/silero_vad.onnx",
                        threshold = 0.45f,
                        minSilenceDuration = 0.6f,
                        minSpeechDuration = 0.2f,
                        windowSize = WINDOW,
                        maxSpeechDuration = 15f,
                    ),
                    sampleRate = SAMPLE_RATE,
                    numThreads = 1,
                    provider = "cpu",
                ),
            )
        } catch (t: Throwable) { emitError("Voice detector failed: ${t.message}"); running = false; return }

        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            emitError("Microphone permission is off."); vad.release(); running = false; return
        }
        val minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        // 16-bit PCM: float capture came out at the wrong rate on some MediaTek phones (seen in Trata).
        val record = try {
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuf, WINDOW * 2 * 8))
        } catch (t: Throwable) { emitError("Microphone unavailable: ${t.message}"); vad.release(); running = false; return }
        if (record.state != AudioRecord.STATE_INITIALIZED) { emitError("Microphone not ready."); record.release(); vad.release(); running = false; return }

        val pcm = ShortArray(WINDOW)
        val chunk = FloatArray(WINDOW)
        // Live buffer of the current utterance (plus 0.3 s before speech started) for partial transcripts.
        val live = ArrayList<FloatArray>()
        val preroll = ArrayDeque<FloatArray>()
        var speaking = false
        var wasMuted = false
        var lastPartial = 0L
        var partialBusy = false
        var lastLevel = 0L
        var peakSinceLevel = 0f
        try {
            record.startRecording()
            while (running) {
                val n = record.read(pcm, 0, pcm.size, AudioRecord.READ_BLOCKING)
                if (n <= 0) continue
                var peak = 0f
                for (i in 0 until n) { val v = pcm[i] / 32768f; chunk[i] = v; peak = maxOf(peak, abs(v)) }
                val frame = if (n == chunk.size) chunk.copyOf() else chunk.copyOf(n)

                val now = SystemClock.elapsedRealtime()
                peakSinceLevel = maxOf(peakSinceLevel, peak)
                if (now - lastLevel > 120) {
                    notifyListeners("level", JSObject().put("level", if (muted) 0.0 else minOf(1.0, peakSinceLevel * 3.0)))
                    lastLevel = now; peakSinceLevel = 0f
                }

                if (muted) {
                    // Drop everything heard while the app speaks.
                    if (!wasMuted) { vad.reset(); live.clear(); preroll.clear(); speaking = false; wasMuted = true }
                    continue
                }
                wasMuted = false

                vad.acceptWaveform(frame)
                if (!speaking && vad.isSpeechDetected()) {
                    speaking = true
                    live.clear(); live.addAll(preroll)
                    lastPartial = now
                    Log.i(TAG, "speech started")
                    notifyListeners("speech", JSObject())
                }
                if (speaking) live.add(frame) else {
                    preroll.addLast(frame); while (preroll.size > PREROLL_FRAMES) preroll.removeFirst()
                }

                // Live transcript while the person is still talking.
                if (speaking && !partialBusy && now - lastPartial > 1200) {
                    lastPartial = now
                    partialBusy = true
                    val snapshot = join(live)
                    decoder.execute {
                        try {
                            val t = transcribe(snapshot)
                            if (t.isNotEmpty() && running && !muted) notifyListeners("partial", JSObject().put("text", t))
                        } catch (_: Throwable) {} finally { partialBusy = false }
                    }
                }

                while (!vad.empty()) {
                    val seg = vad.front().samples
                    vad.pop()
                    speaking = false
                    live.clear()
                    decoder.execute {
                        try {
                            val t0 = SystemClock.elapsedRealtime()
                            val t = transcribe(seg)
                            Log.i(TAG, "heard (${seg.size / 16} ms audio, ${SystemClock.elapsedRealtime() - t0} ms ASR): $t")
                            if (t.isNotEmpty() && !muted) notifyListeners("heard", JSObject().put("text", t).put("ms", seg.size / 16))
                        } catch (e: Throwable) { emitError("Speech decode failed: ${e.message}") }
                    }
                }
            }
        } catch (t: Throwable) {
            emitError("Listening stopped: ${t.message}")
        } finally {
            runCatching { record.stop() }
            record.release()
            vad.release()
            running = false
        }
    }

    private fun join(parts: List<FloatArray>): FloatArray {
        val out = FloatArray(parts.sumOf { it.size })
        var i = 0
        for (p in parts) { System.arraycopy(p, 0, out, i, p.size); i += p.size }
        return out
    }

    private fun emitError(msg: String) {
        Log.e(TAG, msg)
        notifyListeners("error", JSObject().put("message", msg))
    }

    override fun handleOnDestroy() {
        running = false
        decoder.shutdown()
        recognizer?.release()
        recognizer = null
    }

    companion object {
        private const val TAG = "TranaEars"
        private const val SAMPLE_RATE = 16_000
        private const val WINDOW = 512 // 32 ms (Silero v5)
        private const val PREROLL_FRAMES = 10 // about 0.3 s
    }
}
