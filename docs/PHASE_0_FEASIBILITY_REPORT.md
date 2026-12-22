# Phase 0 — Technical Feasibility Report (AutoApply AI / Resumly)

**Date:** 2026-12-22  
**Status:** Windows feasibility **PASS** | Android physical device benchmark **PENDING** (requires real phone + Flutter/Android SDK)

---

## 1. Environment & Tooling Audit

| Item | Observed Value |
| :--- | :--- |
| **Repository** | `e:\Resumly` → `https://github.com/sriram-Kannan-45/Resumly.git` (`main`) |
| **OS** | Microsoft Windows Server 2025 Standard Evaluation (`10.0.26100`, 64-bit) |
| **CPU** | Intel Xeon Silver 4110 (8 cores / 16 threads @ 2.10 GHz) |
| **RAM** | 16.0 GB total (`9.9 GB` free during Phase 0 run; `4.8 GB` at initial check) |
| **GPU** | Microsoft Hyper-V Video / Remote Display Adapter (0 GB VRAM — CPU-only VM) |
| **Disk Free** | `E:` 349.9 GB free, `C:` 110.1 GB free |
| **Found Installed** | Git `2.56.1.windows.2`, Python `3.14.11`, Node `v26.15.1`, Ollama `0.40.25` (with `qwen2.5:7b-instruct-q4_K_M`), Java JDK 8 (`jdk-8.0.514.1-hotspot`), VS Code |
| **Not Installed Yet** | Flutter SDK, Dart, JDK 17+, Android SDK / NDK / `adb`, Visual Studio C++ Build Tools |

> **Note:** On this VM, Git, Python 3.14, Node, and Ollama live in standard install paths but were absent from the restricted subshell `PATH`.

---

## 2. Python 3.14 Windows Binary Wheel Verification (`cp314-win_amd64`)

All tested packages passed `pip install --dry-run --only-binary=:all:` with zero source builds:

- `litert-lm` `0.21.0` (`litert-lm-api` `0.21.0`, `litert-lm-builder` `0.21.0`) — **installed in `.venv`**
- `pydantic` `2.14.4` (`pydantic_core` `2.50.5`)
- `pymupdf` `2.3` (bundles `pymupdf_layout`, `pymupdf4llm`, `onnxruntime` `1.32.0`)
- `python-docx` `1.2.0` (`lxml` `6.2.1`)
- `reportlab` `5.2.0` (`pillow` `13.0.0`)
- `fastapi` `0.168.4` (`starlette` `1.11.2`)

---

## 3. Verified Model Inventory (Hugging Face, `gated=False`, `apache-2.0`)

### Primary: `litert-community/gemma-4-E4B-it-litert-lm` (commit `b36a48015f01c40eb6f973fc4dd3b7e67d1f734e`)

| File | Size | SHA-256 | Local Verification |
| :--- | :--- | :--- | :--- |
| **`gemma-4-E4B-it.litertlm`** | **3.247 GB** (`3,486,040,064` bytes) | `5fe10535721076d52470ace26f54952b1648fbbaf5e56f707e5432a74dc5bd1d` | **Downloaded & SHA-256 MATCH** (`models/`, gitignored) |
| `gemma-4-E4B-it-gpu.litertlm` | 3.13 GB | `06ae3ca30bb4d7f98b4a34444cf67d31ce822d71af91de7ad5b3f808d4508e2a` | Not downloaded (no GPU on VM) |
| `gemma-4-E4B-it-web.litertlm` | 2.77 GB | `3904d826d5dddd25ea173e85204caec09e68ba038116e9b992b69cbdc94f57a0` | Reference only |

### Android 8 GB Fallback: `litert-community/gemma-4-E2B-it-litert-lm`

| File | Size | SHA-256 |
| :--- | :--- | :--- |
| `gemma-4-E2B-it.litertlm` | 2.31 GB | `3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415` |
| `gemma-4-E2B-it-gpu.litertlm` | 2.22 GB | `3128b3d7ac7f261fce24d69fb25f1c6138be9abda54f54d6693c759564121396` |

### `litert-lm describe` Capabilities (`gemma-4-E4B-it.litertlm`)
- Supports Function Call: **YES** | Supports Thinking: **YES** | Speculative Decoding (MTP): **YES**
- Min Runtime Version: `0.20.0` | Max Context Tokens (default metadata): **`4096`** (`Is Dynamic Context: YES`)
- Input Modalities: `Text Vision Audio` | Backends: `CPU GPU` (default `CPU`)
- CLI includes `litert-lm serve` (OpenAI-compatible `127.0.0.1:9379` server with `/v1/chat/completions`, `/v1/embeddings`, `/v1/models`)

---

## 4. Live Windows Benchmark Results (CPU-Only, Offline After Download)

Hardware: Intel Xeon Silver 4110 (CPU), `litert-lm 0.21.0`, `max_num_tokens=4096`, `thinking=False`.

| Test Case | Load Time | Prefill | Decode Speed | JSON Valid | Trap-JD Hallucination Check |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Plain text (`temp=0.0`, MTP `OFF`) | **6.61 s** cold / **0.73 s** warm | 6.71 tok/s (22 tok) | **4.60 tok/s** (28 tok) | N/A | Clean 1-sentence answer |
| `LL_GUIDANCE` + `temp=0.0` + MTP `OFF` (no compact hint) | 6.61 s | — | ~4.6 tok/s | **FAIL** (whitespace loop after `"summary"`) | Content accurate (`missing_skills` right) |
| `LL_GUIDANCE` + `temp=0.0` + MTP `ON` (no compact hint) | 6.61 s | — | ~2× faster (87.9% MTP hit) | **FAIL** (whitespace loop after `"summary"`) | Content accurate (`missing_skills` right) |
| **Case A:** Unconstrained + compact prompt + `temp=0.0` + MTP `ON` | 0.73 s warm | 25.80 tok/s (155 tok) | **7.25 tok/s** (84 tok, 17.59 s) | **PASS** | 0 hallucinations; all 3 skills + 2 missing + 4 `source_fact_ids` |
| **Case B (Recommended):** `LL_GUIDANCE` + compact prompt + `temp=0.2, top_k=64` + MTP `ON` | 0.73 s warm | **28.68 tok/s** (155 tok) | **7.77 tok/s** (84 tok, **16.22 s**) | **PASS** | 0 hallucinations; all 3 skills + 2 missing + 4 `source_fact_ids` |
| **Case C:** `LL_GUIDANCE` + compact prompt + `temp=0.0` + `rep_pen=1.1` + MTP `ON` | 0.73 s warm | 28.84 tok/s (155 tok) | **7.61 tok/s** (75 tok, 15.23 s) | **PASS** | **Minor omission:** dropped `"SQL"` due to repetition penalty! |

### Memory Footprint (Actual OS Process Working Set)
- Python process before model load: **24.0 MB**
- After `litert_lm.Engine(...)` init (mmap): **554.5 MB**
- Peak Working Set during inference (incl. MTP + LLGuidance): **3,041.6 MB (~3.0 GB)** — comfortably fits 16 GB Windows systems.

---

## 5. Runtime Gotchas & Verified Mitigations

1. **`LL_GUIDANCE` Whitespace Loop Bug:** Standard JSON grammar + greedy sampling (`temp=0.0`) without compact-output instruction caused endless `\n  ` whitespace after `"summary"` until hitting `max_output_tokens`.  
   **Fix:** Instruct **compact single-line JSON** + use **`temp=0.2, top_k=64`** (Case B passed cleanly with `MTP=ON` at **98.9%** drafter hit rate), plus deterministic Pydantic post-validation & repair fallback.
2. **Avoid `repetition_penalty` on Skill Extraction:** `repetition_penalty=1.1` caused `"SQL"` to be dropped in Case C. Leave off for factual extraction/matching.
3. **`INT8` KV Cache Not Supported on This Bundle:** Logs `INT8 KV cache is not supported for this model; continuing with default KV cache.`
4. **`use_ringbuffers_local_attention` Is GPU-Only:** Rejected on `CpuConfig` (`expected GpuArtisanConfig`); apply only when selecting GPU backend.
5. **Deprecation Warning:** Pass `litert_lm.Backend.CPU()` (instance), not `litert_lm.Backend.CPU` (class).
6. **Multimodal Init Warnings:** `mel_filterbank.cc` logs harmless audio warnings because vision/audio encoders are inside the same `.litertlm` bundle.
7. **Context Window Note:** Metadata reports default `Max Context Tokens: 4096` (`Is Dynamic Context: YES`). Keep prompts compact / chunked per section (`P01`–`P08`), and explicitly test > 4K dynamic expansion before enabling 8K mode.
8. **CPU-Only Latency Reality:** At **~7.7 tok/s**, a 1,200-token full tailored JSON pass takes **~2.5 minutes** on Xeon CPU (faster on consumer GPU/NPU laptops). Decompose prompts, cache `P01`/`P02`, and stream stage progress in UI.

---

## 6. Android & Cross-Platform Architectural Blockers

1. **`PyMuPDF` (`fitz`) on Android:** No pre-built Android `arm64-v8a` wheels on PyPI (requires manual MuPDF NDK cross-compilation under `Chaquopy`/`serious_python`).  
   **Recommendation:** Use `PyMuPDF` on Windows; use native **PDFium (`pdfrx`)** (or pure-Python fallback) on Android.
2. **`LibreOffice` on Android:** Desktop suite cannot run inside an Android APK (~300–500+ MB on Windows too).  
   **Recommendation:** Use **`ReportLab` / Dart `pdf`** for offline ATS-clean PDF export on both platforms.
3. **Embedded Python APK Bloat:** `serious_python` / `Chaquopy` + `pydantic-core` + `python-docx` adds ~30–50+ MB on `arm64-v8a` and requires careful wheel pinning.
4. **Android RAM Requirement:** `gemma-4-E4B-it.litertlm` peak **~3.0 GB** on desktop; combined with Android OS + background apps, **12 GB+ RAM devices recommended**; default **8 GB phones to `gemma-4-E2B-it.litertlm` (2.31 GB)**.
5. **Future `Sentence Transformers`:** PyTorch is too heavy for Android APKs. Note that `litert-lm 0.21.0` already exposes **`EmbeddingEngine`** (`/v1/embeddings`) — evaluate LiteRT/ONNX embeddings instead of PyTorch when building future semantic matching.

---

## 7. Remaining Phase 0 Items & Recommended Next Step

- [x] Git repo connected & pushed (`main` → `origin/main`)
- [x] `.gitignore` committed (`models/`, `.venv/`, user PII, DBs, secrets)
- [x] Python `3.14.11` Windows wheel matrix verified
- [x] `litert-lm 0.21.0` installed in `.venv`
- [x] `gemma-4-E4B-it.litertlm` downloaded & SHA-256 verified
- [x] Windows offline load time, peak RAM, tok/s, `LL_GUIDANCE`, MTP, and trap-JD checks executed
- [ ] **Android Physical Device Test** (pending real phone + JDK 17+ / Android SDK / `adb` / Flutter SDK)
- [ ] **Architecture Lock Decision** for Windows + Android backend:
  - **Option A (Fastest MVP Start on Windows):** Build **Phase 1 (Resume Parser)** → **Phase 2 (JD Analyzer)** → **Phase 3 (LiteRT-LM Engine)** → **Phase 4–7** as a clean **Python + Pydantic + SQLite** engine right now on Windows (`PyMuPDF` + `python-docx` + `ReportLab` + `litert-lm`), then connect **Flutter UI (Phase 8)** for Windows + Android using platform-native PDF/DOCX adapters on Android.
  - **Option B:** Pause Python Phase 1 until Flutter SDK + JDK 17+ + Android SDK + physical phone are ready to test `flutter_gemma_litertlm` / `serious_python` first.
