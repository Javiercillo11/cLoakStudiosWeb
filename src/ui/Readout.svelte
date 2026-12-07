<script lang="ts">
  import { formatDMS } from '../data/Telemetry';
  import { ui } from './state.svelte';

  const dec = (v: number, d = 1) => v.toFixed(d).replace('.', ',').replace('-', '−');
  const int = (v: number) => String(Math.round(v)).replace('-', '−');
  function vis(m: number) {
    if (m >= 100000) return ['> 100', 'km'];
    if (m >= 1000) return [dec(m / 1000, m < 10000 ? 1 : 0), 'km'];
    return [m < 100 ? '< 100' : int(m / 10) + '0', 'm'];
  }
  const t = $derived(ui.tel!);
  const v = $derived(vis(t.visibility));
</script>

<dl class="block tl" aria-label="Posición y hora">
  <div><dt>Lat</dt><dd>{formatDMS(t.latitude, 'N', 'S')}</dd></div>
  <div><dt>Lon</dt><dd>{formatDMS(t.longitude, 'E', 'O')}</dd></div>
  <div><dt>Rumbo</dt><dd>{String(Math.round(t.heading) % 360).padStart(3, '0')}<i>°</i></dd></div>
  <div class="keep"><dt>Hora</dt><dd>{t.hourText}</dd></div>
</dl>

<dl class="block tr" aria-label="Atmósfera">
  <div class="keep"><dt>Temp</dt><dd>{dec(t.temperature)}<i>°C</i></dd></div>
  <div><dt>Presión</dt><dd>{int(t.pressure)}<i>hPa</i></dd></div>
  <div><dt>Oxígeno</dt><dd>{int(t.oxygen)}<i>%</i></dd></div>
  <div><dt>Ebullición</dt><dd>{dec(t.boiling)}<i>°C</i></dd></div>
  <div><dt>Humedad</dt><dd>{int(t.humidity)}<i>%</i></dd></div>
  <div><dt>Viento</dt><dd>{int(t.wind)}<i>km/h</i></dd></div>
  <div><dt>Visibilidad</dt><dd>{v[0]}<i>{v[1]}</i></dd></div>
  <div><dt>Descenso</dt><dd>{dec(t.descentRate)}<i>m/s</i></dd></div>
</dl>

<style>
  .block { position: absolute; top: 30px; margin: 0; display: grid; gap: 5px; }
  .tl { left: 32px; }
  .tr { right: 32px; }
  .block > div { display: grid; grid-template-columns: 84px auto; align-items: baseline; }
  .tr > div { grid-template-columns: 92px 86px; }
  .block::before { content: ''; display: block; width: 28px; height: 1px; background: var(--line); margin-bottom: 7px; }
  dt { color: var(--dim); text-transform: uppercase; letter-spacing: 0.14em; font-size: 9px; }
  dd { margin: 0; white-space: nowrap; }
  .tr dd { text-align: right; }
  i { font-style: normal; color: var(--dim); margin-left: 4px; }
  /* móvil, también en horizontal (poca altura): la columna entera taparía la frase */
  @media (max-width: 640px), (max-height: 500px) {
    .block { top: 18px; }
    .tl { left: 20px; }
    .tr { right: 20px; }
    /* móvil: la telemetría se reduce a hora y temperatura (la altitud va en el altímetro) */
    .block > div:not(.keep) { display: none; }
    .tr > div { grid-template-columns: auto auto; gap: 10px; }
  }
</style>
