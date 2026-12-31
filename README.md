<p align="center"><img src="build/icon.png" width="96" alt="maincut"></p>

<h1 align="center">maincut</h1>
<p align="center">Editor de vídeo rápido e intuitivo para Windows. Funciona offline, sem marca d'água e sem limite de tamanho. Focado em equipes de jornalismo e conteúdo de noticiário.</p>
<p align="center">Por: João Pedro Amorim e Claude</p>

## O que já faz

- **Timeline com várias trilhas** de vídeo, áudio e texto: arrastar, aparar pelas bordas, dividir (`C`), duplicar, **copiar e colar** (`Ctrl+C` / `Ctrl+V`), repetir (loop), excluir, desfazer e refazer, ímã nas bordas, zoom e seleção por retângulo. As trilhas ficam centralizadas na altura da timeline.
- **Transições** entre clipes: dissolver, para preto, para branco, zoom in, zoom out, zoom com desfoque, deslizar, empurrar e cortina, com duração ajustável.
- **Medidor de áudio** (L e R, de 0 a -60 dB) ao lado da timeline, com largura ajustável.
- **Vídeo:** ajustar ou preencher o quadro, posição, escala, girar (qualquer ângulo ou 90°), espelhar, opacidade, recortar (crop) e velocidade de 0,25x a 4x.
- **Efeitos de imagem:** 8 filtros prontos com intensidade, exposição, brilho, contraste, pretos e brancos, saturação, temperatura e matiz, **equilíbrio de branco com conta-gotas**, **correção automática**, nitidez, desfoque e vinheta. Também salva predefinições ("looks") e copia e cola efeitos entre clipes.
- **LUT de cor (.cube)** com intensidade, **granulação de filme** e **estabilizar vídeo** (tira o tremido de gravações na mão em três níveis, criando uma cópia estabilizada em Vídeos\maincut).
- **Fundo verde (chroma key)** com conta-gotas para escolher a cor.
- **Áreas:** desfocar parte do vídeo (rosto, placa) e **remover logotipo**, posicionando o retângulo direto na prévia.
- **Áudio:** volume até 200%, fade de entrada e de saída, **redução de ruído em três níveis (Leve, Moderado, Intenso)**, **equalizador** com predefinições (voz clara, rádio, telefone…), **tom** (mais grave ou mais agudo, sem mudar a velocidade) e **inverter áudio**. A prévia já toca o som com todos esses efeitos, **separar o áudio do vídeo** na timeline ou salvar como MP3 ou WAV.
- **Automação (Claude por MCP):** no menu **Automação**, um clique conecta o maincut ao Claude Desktop (ou copia o comando do Claude Code). O Claude edita o projeto aberto na tela: importa, corta, acha e tira silêncios, coloca textos e GCs com os campos preenchidos, gera legendas, aplica efeitos e transições, vê a prévia e exporta. Cada ação aparece no registro do menu e pode ser desfeita com Ctrl+Z. O servidor só aceita conexões do próprio computador, com chave.
- **Desfoque que segue o objeto:** na aba Áreas, a área de desfoque acompanha um rosto, uma placa ou uma tela pelo clipe inteiro (clique em "Seguir o objeto" no quadro em que ela está certa). Prévia e exportação usam o mesmo caminho.
- **GCs que se encaixam no formato:** um GC feito em 16:9 se ajusta sozinho em 9:16 ou 1:1, na mesma região da tela e sem sair das bordas (dá para desligar no grupo).
- **Pasta de modelos da equipe:** no painel Modelos, escolha uma pasta da rede ou do Google Drive; os modelos salvos "para a equipe" aparecem no maincut de todos os colegas.
- **Gravar:** tela (inteira ou uma janela), câmera e microfone, juntos ou separados, com o som do computador opcional. Tela e câmera viram arquivos separados; na timeline a câmera entra pequena no canto, numa trilha própria. As gravações ficam em Vídeos\maincut\Gravações.
- **Legendas automáticas (IA offline):** transcreve a fala em português com pontuação e cria a trilha **Legendas**, já dividida em 1 ou 2 linhas. Fonte, tamanho, cor, contorno, tarja e posição mudam todas de uma vez; o texto de cada legenda se corrige na lista do painel. Salva e importa `.srt`. O modelo de fala (~490 MB) é baixado na primeira vez que alguém usa.
- **Voz com IA (offline):** **remover a voz** (deixa só a música) ou **isolar a voz** (tira a música e os sons de fundo), com o modelo Spleeter rodando no próprio computador.
- **Grupos e modelos de GC:** junte textos, formas e imagens com `Ctrl+G`, edite as camadas, anime a entrada e a saída (surgir, deslizar, zoom, pular, revelar, digitação) e salve como modelo com **campos editáveis**. A biblioteca já vem com 6 GCs prontos (tarja de nome e cargo, chamada urgente, local e data, ao vivo, créditos, redes sociais) e importa e exporta pacotes `.gcpack` para os colegas.
- **Formas, adesivos e GIFs animados** (com transparência).
- **Texto:** modelos prontos (título, legenda, tarja azul, chamada amarela…), fonte, tamanho, cor, negrito, itálico, contorno, sombra e fundo com cantos e espaçamento (largura e altura extra) ajustáveis, e maiúsculas, minúsculas, primeira letra ou iniciais das palavras. Fontes embutidas: Montserrat, Roboto, Open Sans, Lato, Poppins, Inter, Merriweather, Libre Baskerville e Playfair Display. Para posicionar, é só arrastar na prévia; o **ímã na tela** encaixa no centro, nas bordas e nos outros objetos (segure `Alt` para mover livre).
- **Imagens animadas:** as mesmas animações de entrada e saída dos textos.
- **Interface ajustável:** os painéis da esquerda e da direita mudam de largura arrastando a borda (dois cliques voltam ao padrão), e os atalhos do teclado podem ser trocados no menu **Atalhos**.
- **Sobre, suporte e atualização automática:** versão do app, campo para pedir ajuda por e-mail e o botão **Procurar atualização**, que baixa a versão nova da página de Releases, confere o arquivo e instala sozinho. Na abertura, o app procura uma vez por dia e avisa com uma faixa discreta.
- **Tela:** 16:9, 9:16, 1:1, 4:5, 4:3 ou o formato original do vídeo, além de cor de fundo e desfoque de fundo.
- **Exportar** com predefinições de um clique (Reels/TikTok, YouTube, Instagram, WhatsApp) em MP4, MOV, WebM, MP3 ou WAV, de 480p a 4K, usando a placa de vídeo (NVIDIA, Intel ou AMD) quando disponível.
- **Várias timelines por projeto** (abas): crie versões diferentes do mesmo material, por exemplo uma longa e uma curta, ou uma 16:9 e outra 9:16. Clique duas vezes para renomear; o botão direito abre Duplicar e Excluir.
- **Prévia leve:** qualidade Total, Metade ou Um quarto, e relógio com o tempo do cursor e a duração total.
- **Proxies automáticos:** vídeo 4K, HEVC ou 10 bits de celular, câmera lenta (acima de 60 fps) e Full HD com taxa muito alta ganham, em segundo plano, uma cópia leve (H.264 720p) que a prévia toca no lugar do original. O painel Mídia mostra o progresso, a caixa **Proxy** ao lado da qualidade liga e desliga, e a exportação sempre usa o arquivo original. As cópias ficam em cache e são feitas uma de cada vez.
- **Configurações:** liga ou desliga a placa de vídeo na exportação e define onde os proxies ficam guardados (pasta do maincut, ao lado do projeto ou outra pasta), com o espaço ocupado e um botão para apagar.
- **Projetos** `.maincut`: salvar, abrir, abrir com dois cliques e localizar arquivos que mudaram de pasta.

## Atalhos

Todos podem ser trocados no menu **Atalhos**. Os padrões:

| Tecla | Ação |
| --- | --- |
| `Espaço` | Reproduzir / pausar |
| `C` | Dividir no cursor |
| `I` / `O` | Marcar início / fim do trecho a exportar (`Ctrl+Shift+X` limpa a marcação) |
| `V` | Setinha: selecionar e mover clipes |
| `B` | Liga e desliga a ferramenta de mover do clipe em diante (o clipe clicado e tudo o que toca dali para frente, em todas as trilhas) |
| `Delete` | Excluir |
| `Ctrl+C` / `Ctrl+V` | Copiar / colar clipes no cursor |
| `Ctrl+D` | Duplicar |
| `Ctrl+G` / `Ctrl+Shift+G` | Agrupar / desagrupar |
| `Ctrl+Z` / `Ctrl+Y` | Desfazer / refazer |
| `←` `→` | Quadro a quadro (`Shift` pula 1 s) |
| `+` / `-` | Zoom da timeline (também `Ctrl+roda do mouse`) |
| `M` | Liga e desliga o ímã |
| `Ctrl+S` / `Ctrl+O` | Salvar / abrir projeto |
| `Ctrl+E` | Exportar |

## Gerar o instalador

O instalador sai pronto pelo GitHub Actions: em **Actions → Gerar instalador Windows → Run workflow**, ou criando uma tag `v0.1.0`. O `maincut-Setup-x.y.z.exe` aparece nos artefatos do job (e na página de Releases, quando gerado por tag).

Para rodar no próprio computador:

```bash
npm install
npm run models     # baixa o modelo de separação de voz (~38 MB)
npm start          # abre o app
npm test           # testa o motor de exportação, as transições e as legendas
npm run test:ui    # testa a interface (no Linux sem tela: xvfb-run -a npm run test:ui)
npm run dist       # gera o instalador em dist/ (no Windows)
```

## Como é feito

- **Electron**: a janela e a interface (HTML, CSS e JavaScript puro, sem framework).
- **FFmpeg** embutido (`ffmpeg-static` e `ffprobe-static`): leitura dos arquivos, miniaturas, forma de onda e exportação.
- **Placas NVIDIA antigas** (GT 740, GTX 650…): o FFmpeg embutido exige um driver que não existe para elas, então a imagem é gravada por um FFmpeg mínimo, `native/nvenc-antigo`, compilado no Actions (no Linux: `native/nvenc-antigo/compilar.sh`). Sem ele, o app funciona igual, só não usa essas placas.
- `engine/effects.js` guarda a matemática dos efeitos. A prévia usa essas contas num shader WebGL (`src/js/fxgl.js`) e a exportação, nos filtros do FFmpeg.
- `engine/proxy.js` decide quais vídeos ganham proxy, gera as cópias leves numa fila e guarda em cache. Só a prévia usa as cópias (`MC.previewPath`).
- `engine/transitions.js` escreve as transições e as animações de imagem como expressões do FFmpeg. A exportação usa essas expressões nos filtros e a prévia calcula as mesmas expressões, então a transição sai igual ao que aparece na tela.
- `engine/exportBuilder.js` transforma o projeto em um `filter_complex` do FFmpeg. As mesmas contas de posição e tamanho são usadas na prévia (`src/js/render.js`). Por isso o que aparece na tela é o que sai no arquivo.
- Textos, formas e GCs (`src/js/graphics.js`) são desenhados pelo próprio app; os animados entram na exportação quadro a quadro, idênticos à prévia.
- A Automação é um servidor MCP (JSON-RPC por HTTP em 127.0.0.1, `engine/automation-server.js`) com as ferramentas na interface (`src/js/automation.js`). O Claude Desktop e o Claude Code falam com ele pela ponte `engine/mcp-bridge.js`, que roda pelo próprio `maincut.exe` em modo Node e abre o app se ele estiver fechado.
- As legendas usam o modelo **NVIDIA Parakeet TDT 0.6B v3** (CC-BY-4.0) com o detector de voz **Silero VAD** (MIT), pelo sherpa-onnx, num processo à parte (`engine/transcribe-worker.js`). `engine/subtitles.js` divide as palavras em legendas e cuida do SRT; na exportação, a trilha de legendas entra como um único vídeo transparente (lista do concat do FFmpeg).
- A separação de voz usa o modelo **Spleeter 2 stems** (Deezer, licença MIT) convertido para ONNX pelo projeto **sherpa-onnx** (Apache-2.0), rodando num processo à parte (`engine/separate-worker.js`).
- Os textos são desenhados pelo próprio app e entram na exportação como imagens transparentes, então a fonte sai idêntica à da prévia.

```
main.js / preload.js     processo principal e ponte segura com a interface
engine/                  FFmpeg e montagem da exportação
src/                     interface (prévia, timeline, painéis, exportação)
test/                    teste do motor e teste da interface
```

## Licença

O maincut é software livre, distribuído sob a **GNU General Public License, versão 3** (`GPL-3.0-only`). Você pode usar, estudar, modificar e redistribuir, desde que as versões modificadas também saiam sob a GPLv3 e com o código-fonte. O texto completo está em [LICENSE](LICENSE).

Copyright (C) 2026 João Pedro Amorim.

O FFmpeg, o sherpa-onnx, os modelos de IA, as fontes e as outras peças de terceiros seguem com as suas próprias licenças, todas compatíveis com a GPLv3. A lista com licença e origem de cada uma está em [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). O instalador leva os dois arquivos, e o menu **Sobre** abre a licença, os avisos e a página do código-fonte.

Quer contribuir? Leia o [CONTRIBUTING.md](CONTRIBUTING.md): toda contribuição de código precisa aceitar o Termo de Contribuição.
