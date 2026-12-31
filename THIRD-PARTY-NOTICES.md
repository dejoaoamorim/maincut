# Avisos de terceiros

O maincut é distribuído sob a **GNU General Public License, versão 3** (somente a versão 3, `GPL-3.0-only`). O texto completo está em [LICENSE](LICENSE).

Copyright (C) 2026 João Pedro Amorim.

O instalador do maincut leva junto, ou baixa na primeira vez que são usados, os componentes abaixo. Cada um continua sob a sua própria licença. Todas são compatíveis com a GPLv3.

## Programas e bibliotecas embutidos

| Componente | Para que serve | Licença | Origem |
| --- | --- | --- | --- |
| Electron 33 (com Chromium e Node.js) | janela e interface | MIT (Chromium: BSD e outras; os avisos vão em `LICENSE.electron.txt` e `LICENSES.chromium.html`, na pasta de instalação) | https://github.com/electron/electron |
| FFmpeg 6.1.1 (`ffmpeg.exe`, via `ffmpeg-static` 5.3) | leitura, prévia e exportação de vídeo e áudio | GPL v3 (compilado com `--enable-gpl --enable-version3`) | binário: https://www.gyan.dev/ffmpeg/builds/ · código-fonte: https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz · pacote: https://github.com/eugeneware/ffmpeg-static |
| FFmpeg 6.1.1 mínimo (`maincut-nvenc-antigo.exe`) | gravar em H.264 com placas NVIDIA antigas | GPL v3 (compilado com `--enable-gpl --enable-version3`) | compilado do código oficial por `native/nvenc-antigo/compilar.sh` · código-fonte: https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz |
| nv-codec-headers (`native/nvenc-antigo/ffnvcodec`) | cabeçalhos da NVIDIA usados na compilação acima (API NVENC 11.1) | MIT | https://github.com/FFmpeg/nv-codec-headers |
| FFprobe 4.0.2 (`ffprobe.exe`, via `ffprobe-static` 3.1) | leitura dos dados dos arquivos | GPL v3 (compilado com `--enable-gpl --enable-version3`); o pacote npm é MIT | https://github.com/joshwnj/ffprobe-static · código-fonte: https://ffmpeg.org/releases/ffmpeg-4.0.2.tar.xz |
| sherpa-onnx (`sherpa-onnx-node` 2.0) | legendas automáticas e separação de voz | Apache-2.0 | https://github.com/k2-fsa/sherpa-onnx |
| ONNX Runtime (dentro do sherpa-onnx) | roda os modelos de IA | MIT | https://github.com/microsoft/onnxruntime |
| tar 7 e dependências (minipass, chownr, yallist, minizlib, fs-minipass) | descompactar os modelos baixados | BlueOak-1.0.0, MIT e ISC | https://github.com/isaacs/node-tar |
| unbzip2-stream 1.4 e dependências | descompactar os modelos baixados | MIT, BSD-3-Clause | https://github.com/regular/unbzip2-stream |

O FFmpeg e o FFprobe rodam como programas separados: o maincut só os chama pela linha de comando. Os binários que vão no instalador são os publicados pelos projetos acima, sem alteração, menos o `maincut-nvenc-antigo.exe`, que é compilado do código do FFmpeg, também sem alteração. As bibliotecas que entram nesses binários (x264, x265, libvpx, libmp3lame, libass e outras) estão listadas na saída de `ffmpeg -version` e na página de cada compilação.

## Modelos de IA

| Modelo | Para que serve | Como chega | Licença | Origem |
| --- | --- | --- | --- | --- |
| Spleeter 2 stems (Deezer), convertido para ONNX pelo sherpa-onnx | remover e isolar a voz | vai no instalador | MIT (modelo) e Apache-2.0 (conversão) | https://github.com/deezer/spleeter |
| Parakeet TDT 0.6B v3 (NVIDIA), versão int8 do sherpa-onnx | legendas automáticas | baixado no primeiro uso | CC BY 4.0 | https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3 |
| Silero VAD | achar os trechos com fala | baixado no primeiro uso | MIT | https://github.com/snakers4/silero-vad |

## Fontes

Montserrat, Roboto, Open Sans, Lato, Poppins, Inter, Merriweather, Libre Baskerville e Playfair Display vão embutidas em `src/assets/fonts`, sob a **SIL Open Font License 1.1**. O texto da licença de cada família está ao lado dos arquivos (`*-OFL.txt`).

## Código-fonte

- **maincut:** https://github.com/dejoaoamorim/maincut. Cada versão publicada tem o código daquela versão na própria página de versões (Releases).
- **FFmpeg e FFprobe:** cada versão publicada do maincut leva, na mesma página de versões, o código-fonte do FFmpeg usado nos três binários (`ffmpeg-<versão>.tar.xz`) e o arquivo `ffmpeg-LEIA-ME.txt`, com a versão e a configuração de compilação de cada um.
