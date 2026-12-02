<script lang="ts">
  import { asset } from '../core/assets';
  import { ui } from './state.svelte';
</script>

<!-- Logo del estudio sobre las nubes blancas del final: decorativo, el nombre ya está en el HTML real. -->
<div class="logo" style="opacity:{ui.logo}" aria-hidden="true">
  <img src={asset('brand/symbol.webp')} alt="" width="84" height="70" />
  <p>cLoak <span>Studios</span></p>
</div>

<style>
  .logo { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 20px; color: var(--ink); will-change: opacity; }
  img { display: block; width: clamp(60px, 7vw, 92px); height: auto; }
  p { margin: 0; font-family: var(--font-sans); font-weight: 300; font-size: clamp(26px, 3.4vw, 44px); letter-spacing: 0.01em; line-height: 1; text-align: center; }
  span { display: block; font-family: var(--font-mono); font-size: 0.3em; letter-spacing: 0.44em; text-transform: uppercase; color: rgba(37, 42, 50, 0.6); margin-top: 0.5em; padding-left: 0.44em; }
</style>
