**Instalação:** baixe o `maincut-Setup-*.exe` abaixo e dê dois cliques. Se o Windows mostrar "O Windows protegeu o computador", clique em **Mais informações** e depois em **Executar assim mesmo**.

**Novidades da 0.8.6**
- Placas NVIDIA antigas, como a GT 740 e a GTX 650: o maincut passa a tentar usá-las na exportação, com o driver 471.41 ou mais novo. Em Configurações e em "Processar com", elas aparecem como "NVIDIA (modelo antigo)". Se a placa falhar, a exportação termina sozinha pelo processador. Ainda não foi testado numa placa dessas: se você tem uma, conte se funcionou

**Novidades da 0.8.5**
- Exportação de timelines grandes: projetos com dezenas ou centenas de clipes não ficam mais parados em 99%. O maincut abria todos os arquivos de uma vez e a memória do computador acabava; agora exporta poucos clipes por vez, com a placa de vídeo ou o processador, e junta tudo no fim sem perder qualidade
- A placa de vídeo que tinha sido marcada como "parou de responder" por causa disso volta a ser usada no Automático
- Durante a exportação, a porcentagem mostrada é a da etapa atual: depois de preparar os clipes, a barra recomeça do zero
- Transições: o som do clipe não perde mais os últimos 30 milésimos de segundo na exportação

**Novidades da 0.8.4**
- Estabilizar vídeo: corrigidas as falhas de imagem (borrões em blocos) que apareciam em alguns vídeos, principalmente os de celular. O vídeo estabilizado também ficou mais leve para a prévia pular de um ponto a outro. **Importante:** nos clipes que já foram estabilizados com falha, o defeito ficou gravado no arquivo; estabilize de novo a partir do vídeo original
- Suavizar movimento: na aba Velocidade do clipe, duas opções novas deixam a câmera lenta e a aceleração mais fluidas, na prévia e na exportação. "Mesclagem de quadros" mistura os quadros vizinhos e é a mais rápida; "Fluxo óptico" calcula o movimento da imagem, é a mais suave e a mais demorada, e pode deformar um pouco o que se mexe muito rápido. A prévia prepara uma cópia suave e, até ela ficar pronta, mostra o clipe sem suavizar

**Novidades da 0.8.3**
- Reverso: na aba Velocidade do clipe, a opção "Tocar de trás para frente" inverte o vídeo na prévia e na exportação. O som acompanha; para mantê-lo normal, desligue "Inverter áudio" na aba Áudio. A prévia prepara uma cópia leve e, até ela ficar pronta, mostra os quadros aos saltos
- Mover do clipe em diante (ferramenta B): agora leva também o que já está tocando no ponto clicado, em todas as trilhas, como uma música ou um texto que começou antes do clipe. O que já terminou ali e as trilhas com cadeado ficam parados
- Encolher trilha: botão novo ao lado do olho e do som, em todas as trilhas. A trilha fica baixinha, só com o nome dos clipes, sem miniaturas nem ondas, o que economiza espaço e deixa a timeline mais leve. A escolha fica salva no projeto

**Novidades da 0.8.2**
- Timeline grande sem travar: arrastar e selecionar clipes ficou muito mais leve em projetos longos, e a prévia fecha os vídeos que estão longe do cursor, para não encher a memória
- Mover do clipe em diante: com a ferramenta B, clique num clipe e arraste; ele e tudo o que começa dali para frente, em todas as trilhas, andam juntos. O que vem antes e as trilhas com cadeado ficam parados. O botão novo de setinha (tecla V) volta à seleção normal
- Excluir e fechar espaço / Fechar espaço: a trilha clicada encosta e as outras recuam a mesma quantidade de quadros, para não perder o sincronismo. Trilhas com cadeado ficam paradas; se uma trilha não tiver espaço para recuar tudo, ela para ao encostar e um aviso diz qual foi
- Janela Configurações, à esquerda de Sobre: liga ou desliga a placa de vídeo na exportação e escolhe onde ficam os proxies (pasta do maincut no disco C, ao lado do projeto ou outra pasta), com o espaço ocupado e um botão para apagá-los
- Os proxies saíram da pasta temporária do Windows, que podia ser limpa sozinha

**Novidades da 0.8.0**
- Proteção contra exportação parada em 99%: quando a placa de vídeo não devolve os últimos quadros, o maincut percebe (30 segundos parado no fim), refaz sozinho pelo processador e deixa de usar aquela placa no Automático. A janela mostra "finalizando o arquivo…" no fim, e cancelar não deixa mais um arquivo pela metade
- Exportar só um trecho: aperte I para marcar o início e O para marcar o fim (ou use os botões { } ao lado da tesoura). Com um trecho marcado, a exportação sai só com ele; sem marca, sai a timeline inteira como sempre. Ctrl+Shift+X limpa a marcação, e na janela Exportar dá para escolher entre o trecho e a timeline inteira
- Mover a timeline inteira: o botão novo ao lado da tesoura (ou a tecla B) liga a ferramenta; arraste em qualquer ponto das trilhas para levar todos os clipes juntos para frente ou para trás, sem mudar a distância entre eles. Trilhas com cadeado ficam paradas. B de novo ou Esc desliga

**Novidades da 0.7.7**
- Painel Mídia: o arquivo que está em uso na timeline mostra o selo "Usando" (vale para todas as timelines do projeto)
- Painel Mídia: botão direito num arquivo permite apagá-lo do projeto ou, quando ele foi movido de pasta, localizá-lo; os outros que faltam e estão na mesma pasta são achados juntos
- O nome do projeto no topo e no título da janela agora é o do arquivo salvo, ao abrir, salvar e "Salvar como" (antes ficava "Projeto sem título")

**Novidades da 0.7.6**
- Excluir e fechar espaço (ripple delete): botão direito num clipe apaga e puxa o resto da trilha para a esquerda; botão direito no buraco entre dois trechos mostra "Fechar espaço". Atalho Shift+Delete
- Vários clipes selecionados (Ctrl+clique ou retângulo) sobem ou descem de trilha juntos, mesmo estando em trilhas diferentes; se faltar trilha em cima, o maincut cria um novo Vídeo
- Volume até 400% para áudios muito baixos, e a prévia agora toca o ganho de verdade (antes parava em 100%)

**Novidades da 0.7.5**
- Importação mais rápida: miniaturas cerca de 10x mais rápidas, com "Carregando…" no cartão e no clipe enquanto ficam prontas
- Proxy: opção "Todos" para gerar cópia leve de todos os vídeos (além de "Só pesados"); vídeos leves sem proxy mostram o selo "Original"

**Novidades da 0.7.4**
- Caixa de texto com quebra de linha: com o texto selecionado, arraste as alças das laterais, de cima ou de baixo na prévia para escolher a largura e a altura da caixa; a frase quebra linha sozinha dentro dela (na exportação também). Os cantos continuam mudando a escala
- Exportar: tamanho estimado do arquivo (≈ MB/GB) ao lado da duração, que muda com formato, resolução, qualidade e quadros/s e fica mais preciso a cada exportação
- Caixa de sucesso da exportação mostra o tamanho final do arquivo e ganhou o botão Fechar
- O maincut agora é software livre sob a licença GNU GPL versão 3: o menu Sobre mostra a licença, com links para o texto da licença, os avisos de terceiros e o código-fonte
- O código-fonte do FFmpeg e do FFprobe que vão no instalador fica nesta mesma página (arquivos `ffmpeg-*.tar.xz` e `ffmpeg-LEIA-ME.txt`, com a versão e a configuração de cada um)
- Quem quiser contribuir com código encontra o termo de contribuição no CONTRIBUTING.md

**Novidades da 0.7.3**
- Timeline: arrastar um vídeo ou texto acima da trilha mais alta cria o Vídeo 2 (ou Texto 2) sozinho; arrastar um áudio abaixo da última trilha de áudio cria o Áudio 2
- Cadeado nas trilhas, ao lado do olho: a trilha bloqueada fica listrada e opaca, e os clipes dela não se mexem, não são cortados nem selecionados, e nada novo entra nela
- Automação no modelo endereço + porta + token: um interruptor liga o servidor MCP em 127.0.0.1, a porta pode ser trocada e o token pode ser mostrado, copiado ou renovado (o antigo deixa de valer na hora). O Claude Code e outros agentes com MCP por HTTP (Cursor, VS Code…) se conectam direto pelo endereço com o token; o Claude Desktop continua pela ponte, que acompanha porta e token sozinha

**Novidades da 0.7.2**
- O menu Sobre e a busca de atualização mostram a versão certa (na 0.7.1 o app ainda se apresentava como 0.7.0 e oferecia a própria 0.7.1 de novo)

**Novidades da 0.7.1**
- Proxies: vídeo 4K, HEVC/10 bits ou câmera lenta ganha uma cópia leve só para a prévia; a exportação usa o original
- Keyframes de posição, escala, opacidade e volume
- Salvamento automático a cada 30 s e recuperação do projeto depois de um travamento
- Timeline: miniaturas sem esticar, barras do áudio por nível, zoom até caber tudo e J/K/L para retroceder, pausar e acelerar

**Novidades da 0.7.0**
- Desfoque que segue o objeto: a área de desfoque acompanha um rosto ou uma placa pelo clipe inteiro (aba Áreas → Seguir o objeto)
- GCs se encaixam no formato: uma tarja feita em 16:9 se ajusta sozinha em 9:16 e 1:1, na mesma região da tela
- Pasta de modelos da equipe: escolha uma pasta da rede ou do Google Drive no painel Modelos e salve modelos "para a equipe"
- Automação: nova ferramenta para o Claude desfocar áreas (com opção de seguir o objeto)

**Novidades da 0.6.0**
- Automação: o Claude edita o projeto aberto no maincut (menu Automação → Conectar ao Claude Desktop). Importa, corta, acha e tira silêncios, coloca textos e GCs, gera legendas, aplica efeitos, vê a prévia e exporta; tudo aparece na tela e se desfaz com Ctrl+Z
- Gravar: tela, câmera e microfone (juntos ou separados), com som do computador opcional; a câmera entra no canto numa trilha própria

**Novidades da 0.5.1**
- A borda de cima da timeline fica azul ao passar o mouse e ao arrastar (dois cliques voltam à altura padrão)
- Projeto novo abre com uma trilha de vídeo só
- A onda do áudio na timeline cresce ou diminui com o volume e afina nos fades de entrada e saída

**Novidades da 0.5.0**
- Legendas automáticas por IA, sem internet: painel Legendas, trilha própria, 1 ou 2 linhas, estilo único para todas (fonte, tamanho, cor, contorno, tarja e posição), correção do texto na lista, salvar e importar .srt. Na primeira vez o app baixa o modelo de fala (~490 MB)
- Atualização automática: o botão Procurar atualização (menu Sobre) baixa e instala a versão nova; na abertura o app avisa quando há versão nova
- LUT de cor (.cube) com intensidade
- Granulação de filme
- Estabilizar vídeo (leve, média ou forte)

**Novidades da 0.4.2**
- Suporte do menu Sobre envia direto pelo Web3Forms

**Novidades da 0.4.1**
- A onda do áudio dos vídeos fica numa faixa própria, colada embaixo das miniaturas
- Suporte (menu Sobre): mostra o motivo quando o envio falha e oferece enviar pelo programa de e-mail

**Novidades da 0.4.0**
- Transições: dissolver, para preto, para branco, zoom in, zoom out, zoom com desfoque, deslizar, empurrar e cortina (painel Transições)
- Medidor de áudio L e R ao lado da timeline
- Atalhos configuráveis (menu Atalhos); dividir agora é a tecla C, e + e - mudam o zoom
- Copiar e colar clipes na timeline (Ctrl+C e Ctrl+V)
- Ímã na tela: textos, formas e imagens encaixam no centro, nas bordas e nos outros objetos
- 9 fontes novas (Montserrat, Roboto, Open Sans, Lato, Poppins, Inter, Merriweather, Libre Baskerville, Playfair Display)
- Tarja do texto com cantos, largura e altura ajustáveis, e opção de maiúsculas, minúsculas ou iniciais
- Animação de entrada e saída nas imagens
- Painéis laterais com largura ajustável, trilhas centralizadas na timeline e botões liga/desliga menores
- Menu Sobre, com a versão e um campo de suporte por e-mail

**O que tem no maincut**
- Timeline com várias trilhas de vídeo, áudio e texto: arrastar, aparar, dividir, duplicar, repetir, ímã, zoom, desfazer e refazer
- Quadro: ajustar ou preencher, posição, escala, girar, espelhar, opacidade, recortar e velocidade de 0,25x a 4x
- Ajustes: brilho, contraste, saturação e desfoque
- Áudio: volume, fades, separar áudio, salvar como MP3 ou WAV
- Redução de ruído Leve, Moderada ou Intensa, que já toca na prévia
- Textos com modelos prontos (título, legenda, tarjas, chamada)
- Tela: 16:9, 9:16, 1:1, 4:5, 4:3 ou o formato original, com cor de fundo e desfoque de fundo
- Exportação em MP4, MOV, WebM, MP3 ou WAV, de 480p a 4K, sem marca d'água e com placa de vídeo quando disponível
