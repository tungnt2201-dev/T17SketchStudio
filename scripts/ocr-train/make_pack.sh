#!/usr/bin/env bash
# Fine-tuned VietOCR checkpoint -> ONNX (fp32, checked against PyTorch) -> weight-only int8 -> local .t17model pack.
#   scripts/ocr-train/make_pack.sh .cache/ocr-train/run1/best.pt .cache/ocr-train/pack 0.1.0
# The pack is a third-party module (id t17.handwriting-vi-hat2023, type handwriting-ocr): install it with
# AI Module Manager -> Install from Local File; Smart Scan then offers it as an extra OCR engine. It stays on this
# computer: the training data (HAT2023) has no stated licence, so the model is for personal / internal use only.
set -euo pipefail
CKPT=${1:?checkpoint}; OUT=${2:-.cache/ocr-train/pack}; VER=${3:-0.1.0}
ROOT=$(cd "$(dirname "$0")/../.." && pwd); PY=${PYTHON:-python3}; V="$ROOT/scripts/vietocr"
mkdir -p "$OUT/onnx" "$OUT/files"; OUT=$(cd "$OUT" && pwd)  # absolute: the int8 step runs in a subshell under $OUT/onnx
"$PY" "$V/export_onnx.py" "$CKPT" "$OUT/onnx"
( cd "$OUT/onnx" && "$PY" "$V/const2init.py" enc.onnx enc.ci.onnx && "$PY" "$V/const2init.py" dec.onnx dec.ci.onnx \
  && "$PY" "$V/weight_int8.py" enc.ci.onnx "$OUT/files/vietocr_hat2023_enc.w8.onnx" && "$PY" "$V/weight_int8.py" dec.ci.onnx "$OUT/files/vietocr_hat2023_dec.w8.onnx" )
SHA=$(sha256sum "$CKPT" | cut -d' ' -f1)
node -e '
const fs=require("fs"),[,root,out,ver,sha,ckpt]=process.argv;
const v=JSON.parse(fs.readFileSync(root+"/.cache/vietocr-onnx/vocab.json","utf8"));
Object.assign(v,{model:"vietocr vgg_transformer fine-tuned on HAT2023 (T17 "+ver+")",weights_sha256:sha});
fs.writeFileSync(out+"/files/vocab.json",JSON.stringify(v,null,1));
const f=p=>({path:p,size:fs.statSync(out+"/files/"+p).size,sha256:require("crypto").createHash("sha256").update(fs.readFileSync(out+"/files/"+p)).digest("hex")});
const files=[Object.assign(f("vietocr_hat2023_enc.w8.onnx"),{role:"encoder"}),Object.assign(f("vietocr_hat2023_dec.w8.onnx"),{role:"decoder"}),Object.assign(f("vocab.json"),{role:"vocab"})];
const m={schemaVersion:1,id:"t17.handwriting-vi-hat2023",name:"VietOCR fine-tune HAT2023 (thử nghiệm)",version:ver,type:"handwriting-ocr",kind:"model",runtime:"onnx",platform:["any"],offline:true,
 models:files.filter(x=>x.path.endsWith(".onnx")),assets:files.filter(x=>!x.path.endsWith(".onnx")),dependencies:["t17.runtime.onnx"],permissions:["local-image-processing"],
 license:"Apache-2.0 (VietOCR code + weights); fine-tuned on HAT2023 — data licence not stated: personal / internal use only, do not redistribute",developer:"pbcquoc/vietocr, fine-tuned by T17 (scripts/ocr-train)",
 description:"Bản VietOCR huấn luyện thêm trên 40.000 ảnh chữ viết tay HAT2023 (SoICT Hackathon 2023). Chỉ dùng cá nhân / nội bộ, không phát hành. Chọn trong Smart Scan → Bộ máy OCR để so với VietOCR gốc.",
 tier:"optional",attribution:"VietOCR (Apache-2.0, github.com/pbcquoc/vietocr). Fine-tuned on DataStudio/OCR_handwritting_HAT2023 (Hugging Face; SoICT Hackathon 2023, rights not verified). Checkpoint SHA-256 "+sha+"."};
fs.writeFileSync(out+"/manifest.json",JSON.stringify(m,null,1));
' "$ROOT" "$OUT" "$VER" "$SHA" "$CKPT"
node "$ROOT/scripts/make-pack.cjs" --manifest "$OUT/manifest.json" --files "$OUT/files" --license "$ROOT/electron/vision/licenses/Apache-2.0.txt" --out "$OUT/t17.handwriting-vi-hat2023-$VER.t17model"
