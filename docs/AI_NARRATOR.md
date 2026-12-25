# AI narrator (experimental)

Off by default; nothing shown or downloaded unless opted in. Settings -> narrator on shows ~1.8GB warning + confirm. WebLLM library is bundled same-origin as webllm.js (lazy, only after opt-in); model downloads from Hugging Face and is browser-cached. Main menu shows readiness only when opted in; before entering world player may wait or play now with authored text while it prepares. Scene clears/pauses behave normally whether narrator ready or not; narrate() never blocks on model load. Engine facts authoritative; validation/fallback as before. Built with Llama.
