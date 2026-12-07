package ai.trana.companion;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // On-device Hindi speech (AI4Bharat IndicConformer via sherpa-onnx).
        registerPlugin(TranaEarsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
