import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/plus-jakarta-sans";
import "./mobile.css";
import { Companion } from "@/components/companion/Companion";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Companion />
  </StrictMode>,
);
