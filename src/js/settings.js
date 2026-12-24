'use strict';
/* maincut — janela Configurações: placa de vídeo na exportação e pasta dos proxies */
(function () {
  const S = MC.state;
  const root = document.getElementById('modalRoot');
  const isOpen = () => !!document.getElementById('settingsModal');
  let gpu = null; // { ok, bad } de MC.gpu.status(), ou null enquanto procura
  let folder = null; // situação da pasta dos proxies
  let confirmClear = false;

  function gpuHtml() {
    if (!S.gpuExport) return '<p class="hint" id="gpuInfo">Desligada: a exportação usa só o processador.</p>';
    if (!gpu) return '<p class="hint" id="gpuInfo">Procurando a placa de vídeo…</p>';
    const list = (l) => MC.escape(l.join(' e '));
    const ok = gpu.ok.length ? `Pronta para usar: <b>${list(gpu.ok)}</b>.` : '';
    if (gpu.bad.length) {
      return `<p class="hint warn" id="gpuInfo">${ok} Fora do Automático: <b>${list(gpu.bad)}</b>, porque falhou ou travou numa exportação. ${ok ? '' : 'O Automático está usando o processador. '}<button class="link-btn" data-cf="gpuRetry">Usar de novo</button></p>`;
    }
    return `<p class="hint" id="gpuInfo">${ok || 'Nenhuma placa de vídeo compatível foi encontrada, então a exportação usa o processador.'}</p>`;
  }

  function usageHtml(f) {
    if (!f.count) return 'Nenhum proxy guardado.';
    const n = f.count === 1 ? '1 arquivo' : `${f.count} arquivos`;
    if (confirmClear) {
      return `Apagar os proxies (${n})? Seus vídeos originais não são apagados. <button class="link-btn" data-cf="clearYes">Apagar</button> · <button class="link-btn" data-cf="clearNo">Cancelar</button>`;
    }
    return `Espaço ocupado: <b>${MCEngine.formatSize(f.bytes, false)}</b> (${n}). <button class="link-btn" data-cf="clear">Apagar proxies</button>`;
  }

  function folderHtml() {
    if (!folder) return '<p class="hint">Carregando…</p>';
    const f = folder;
    const opts = [
      ['default', 'Pasta do maincut (padrão)'],
      ['project', 'Ao lado do projeto salvo'],
      ['custom', 'Outra pasta…'],
    ];
    return `<select id="proxyFolder" data-cf="mode">${opts.map(([v, l]) => `<option value="${v}" ${f.mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="cf-path" id="proxyFolderPath">${MC.escape(f.current)}</div>
      ${f.mode === 'project' && !S.path ? '<p class="hint warn">Este projeto ainda não foi salvo. Até lá, os proxies dele ficam na pasta do maincut.</p>' : ''}
      <div class="cf-btns"><button class="secondary" data-cf="open">Abrir pasta</button>${f.mode === 'custom' ? '<button class="secondary" data-cf="choose">Trocar pasta</button>' : ''}</div>
      <p class="hint">A mudança vale para os próximos proxies. Os que já estão prontos ficam onde estão e continuam valendo.</p>
      <p class="hint" id="proxyUsage">${usageHtml(f)}</p>`;
  }

  function render() {
    root.innerHTML = `<div class="modal" id="settingsModal">
      <header>Configurações<button class="icon" data-cf="close">${MC_icon('x', 16)}</button></header>
      <div class="body">
        <label class="cf-check"><input type="checkbox" id="gpuExport" data-cf="gpu" ${S.gpuExport ? 'checked' : ''}> <b>Usar a placa de vídeo para exportar</b></label>
        <p class="hint">Costuma deixar a exportação mais rápida. Se der problema no seu computador, desligue.</p>
        ${gpuHtml()}
        <div class="about-sep"></div>
        <b>Onde guardar os proxies</b>
        <p class="hint">Proxies são as cópias leves que a prévia usa. A exportação sempre usa os vídeos originais.</p>
        ${folderHtml()}
      </div>
      <footer><button class="primary" data-cf="close">Fechar</button></footer></div>`;
  }
  const update = () => { if (isOpen()) render(); };

  async function loadGpu() {
    if (!S.gpuExport) return;
    gpu = await MC.gpu.status();
    update();
  }

  MC.openSettings = () => {
    gpu = null; folder = null; confirmClear = false;
    render();
    window.mc.proxyFolderStatus(S.path).then((f) => { folder = f; update(); });
    loadGpu();
  };

  async function choose() {
    const r = await window.mc.proxyFolderChoose(S.path);
    if (r && r.error) MC.toast(r.error, 4500);
    else if (r) folder = r;
    update(); // cancelou: a lista volta para a opção que estava valendo
  }

  root.addEventListener('change', async (e) => {
    if (!isOpen()) return;
    if (e.target.dataset.cf === 'gpu') { MC.gpu.set(e.target.checked); gpu = null; update(); loadGpu(); }
    if (e.target.dataset.cf === 'mode') {
      if (e.target.value === 'custom') { choose(); return; }
      folder = await window.mc.proxyFolderMode(e.target.value, S.path);
      update();
    }
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cf]');
    if (!b || !isOpen()) return;
    const a = b.dataset.cf;
    if (a === 'close') root.innerHTML = '';
    if (a === 'gpuRetry') { MC.gpu.retry(); loadGpu(); }
    if (a === 'open' && await window.mc.proxyFolderOpen(S.path)) MC.toast('Não foi possível abrir essa pasta. Confira se o disco está conectado.', 4500);
    if (a === 'choose') choose();
    if (a === 'clear' || a === 'clearNo') { confirmClear = a === 'clear'; update(); }
    if (a === 'clearYes') {
      confirmClear = false;
      const bytes = await MC.clearProxies();
      folder = await window.mc.proxyFolderStatus(S.path);
      update();
      MC.toast(`Proxies apagados: ${MCEngine.formatSize(bytes, false)} liberados. Eles são gerados de novo quando você reabrir o projeto.`, 5000);
    }
  });
})();
