<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import Button from '../../ui/common/Button.svelte';
  import Icon from '../../ui/common/Icon.svelte';
  import { startAmbience } from '../tour/ambience';
  import { FADE_SECONDS, SHOT_SECONDS, STOPS, exitTour, pauseTour, skipStop, startTour, tour } from '../tour/playback';

  const duration = STOPS.length * SHOT_SECONDS;
  let dialog: HTMLDialogElement;
  let visible = $state(true);
  let timer: ReturnType<typeof setTimeout>;
  let audio = $state.raw<ReturnType<typeof startAmbience> | null>(null);
  let unavailable = $state(typeof AudioContext === 'undefined');
  const active = $derived(!!$tour);
  const fade = $derived($tour ? Math.max(0, 1 - Math.min($tour.elapsed, SHOT_SECONDS - $tour.elapsed) / FADE_SECONDS) : 0);

  function mute() {
    audio?.stop();
    audio = null;
  }

  async function toggleSound() {
    if (audio) { mute(); return; }
    let sound: ReturnType<typeof startAmbience> | null = null;
    try {
      sound = startAmbience();
      audio = sound;
      await sound.ready;
    } catch {
      if (audio !== sound) return;
      mute();
      unavailable = true;
    }
  }

  function reveal() {
    if (!tour.get()) return;
    visible = true;
    clearTimeout(timer);
    timer = setTimeout(() => { visible = false; }, 3400);
  }

  async function play(index?: number) {
    startTour(index);
    reveal();
    await tick();
    dialog.focus();
  }

  function close() {
    clearTimeout(timer);
    mute();
    exitTour();
    dialog?.close();
  }

  // Includes the automatic return after the last flyby.
  $effect(() => {
    if (!active && dialog.open) close();
  });
  onDestroy(close);

  // Capture before the rig's window shortcuts. Keyup still reaches the rig so
  // a movement key released in the picker doesn't stick on return.
  function onkey(e: KeyboardEvent) {
    if (!dialog.open) return;
    e.stopPropagation();
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (!active) return;
    reveal();
    if (e.key === 'ArrowRight') skipStop(1);
    else if (e.key === 'ArrowLeft') skipStop(-1);
    else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (!e.repeat) pauseTour();
    }
  }
</script>

<svelte:window onkeydowncapture={onkey} />

<div class="launch" style:opacity={active ? 0 : 1}>
  <Button label="Tour" icon="play" title="Cinematic tour" onclick={() => dialog.showModal()} />
</div>

<dialog bind:this={dialog} aria-label="Cinematic tour" class:active class:idle={active && !visible && !$tour?.paused} oncancel={close}
  onpointermove={reveal} onpointerdown={reveal}>
  {#if $tour}
    <div class="fade" style:opacity={fade}></div>
    <div class="controls">
      <div class="top">
        <div aria-live="polite">
          <span class="tag">{$tour.solo ? 'Flyby' : `Grand tour  ·  ${$tour.index + 1} / ${STOPS.length}`}</span>
          <h2>{STOPS[$tour.index].name}</h2>
        </div>
        <Button label="Exit tour" icon="close" title="Exit tour (Esc)" onclick={close} />
      </div>
      <div class="bottom">
        <div class="transport">
          {#if !$tour.solo}
            <button type="button" aria-label="Previous stop" title="Previous stop (←)" disabled={!$tour.index}
              onclick={() => skipStop(-1)}><Icon name="reverse" /></button>
          {/if}
          <button type="button" class="play" aria-label={$tour.paused ? 'Resume tour' : 'Pause tour'}
            title={$tour.paused ? 'Resume tour (Space)' : 'Pause tour (Space)'} onclick={pauseTour}>
            <Icon name={$tour.paused ? 'play' : 'pause'} />
          </button>
          {#if !$tour.solo}
            <button type="button" class="next" aria-label="Next stop" title="Next stop (→)" disabled={$tour.index === STOPS.length - 1}
              onclick={() => skipStop(1)}><Icon name="reverse" /></button>
          {/if}
          <button type="button" class="sound" disabled={unavailable} aria-pressed={!!audio} onclick={toggleSound}>
            {unavailable ? 'Audio unavailable' : audio ? 'Mute sound' : 'Enable sound'}
          </button>
        </div>
        <p>Move or tap for controls · Esc to exit</p>
      </div>
      <div class="progress" style:width={`${100 * $tour.elapsed / SHOT_SECONDS}%`}></div>
    </div>
  {:else}
    <header>
      <span class="tag">Cinematic tour</span>
      <button type="button" aria-label="Close tour picker" onclick={close}><Icon name="close" /></button>
    </header>
    <h2>Solar System</h2>
    <p>{prefersReducedMotion.current ? 'Still views with gentle fades.' : 'A quiet flight from the Sun to Pluto.'}
      Your view returns when you exit.</p>
    <button type="button" class="grand" onclick={() => play()}>
      <Icon name="play" />
      Grand tour
      <small>{STOPS.length} stops · {Math.floor(duration / 60)}m {duration % 60}s</small>
    </button>
    <div class="section">
      <span class="tag">{prefersReducedMotion.current ? 'Single view' : 'Single flyby'}</span>
      <small>{SHOT_SECONDS}s</small>
    </div>
    <div class="stops">
      {#each STOPS as stop, i}
        <button type="button" onclick={() => play(i)}>
          <span class="disc" class:rings={stop.name === 'Saturn'} class:sun={i === 0} style:--tint={stop.color}></span>
          {stop.name}
        </button>
      {/each}
    </div>
  {/if}
</dialog>

<style>
  .launch { position: fixed; z-index: 11; top: 16px; right: 124px; }
  dialog {
    position: fixed; inset: 0; margin: auto; padding: 18px 22px 22px; width: min(390px, 94vw);
    color: var(--text); background: var(--glass-solid); border: 1px solid var(--line-hi); border-radius: 14px;
    box-shadow: var(--shadow); backdrop-filter: blur(16px); max-height: 94dvh;
  }
  dialog::backdrop { background: rgba(0, 2, 8, .52); }
  header, .section, .top { display: flex; align-items: center; justify-content: space-between; }
  .tag, small { font: 11px/1.3 var(--mono); color: var(--soft); }
  .tag { text-transform: uppercase; letter-spacing: .18em; color: var(--accent-hi); font-size: 10px; }
  h2 { font-size: 26px; font-weight: 400; letter-spacing: .035em; margin: 4px 0; }
  p { font-size: 13px; line-height: 1.55; color: var(--soft); }
  button {
    display: flex; align-items: center; justify-content: center; gap: 12px; cursor: pointer;
    color: var(--text); background: transparent; border: 1px solid transparent; border-radius: 7px;
    font: 500 13px var(--sans); min-height: 38px; min-width: 38px;
  }
  header button { margin: -4px -9px -4px 0; color: var(--soft); }
  button:hover:enabled { background: rgba(120, 200, 255, .1); border-color: var(--line-hi); }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  button:disabled { opacity: .4; cursor: default; }
  .grand {
    width: 100%; justify-content: flex-start; padding: 14px; margin: 18px 0 22px;
    background: linear-gradient(110deg, rgba(94, 200, 255, .2), rgba(94, 200, 255, .04));
    border-color: var(--line-hi); color: var(--accent-hi); font-size: 14px;
  }
  .grand small { margin-left: auto; }
  .section { margin-bottom: 10px; }
  .stops { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .stops button { border-color: var(--line); justify-content: flex-start; padding: 0 14px; min-height: 42px; }
  .disc {
    width: 14px; height: 14px; border-radius: 50%; position: relative;
    background: radial-gradient(circle at 25% 28%, var(--tint) 12%, #030712 90%);
  }
  .sun { background: radial-gradient(#fff9df, var(--tint)); box-shadow: 0 0 10px #ffc06870; }
  .rings::after {
    content: ''; position: absolute; inset: 4px -5px; border: 1px solid var(--tint);
    border-top-color: transparent; border-radius: 50%; transform: rotate(-28deg);
  }
  dialog.active {
    width: 100%; height: 100%; max-width: none; max-height: none; padding: 0; border: 0; border-radius: 0;
    background: transparent; backdrop-filter: none; box-shadow: none; outline: none; overflow: hidden; touch-action: none;
  }
  dialog.active::backdrop { background: transparent; }
  .fade, .controls { position: absolute; inset: 0; }
  .fade { background: #000; }
  .controls {
    background: linear-gradient(#020610a8, transparent 22% 74%, #020610ba);
    text-shadow: 0 1px 6px #000; transition: opacity .35s;
  }
  .idle { cursor: none; }
  .idle .controls { opacity: 0; pointer-events: none; }
  .top { align-items: flex-start; padding: clamp(16px, 4vw, 42px); }
  .top h2 { font-size: clamp(22px, 3.5vw, 42px); font-weight: 300; }
  .bottom { position: absolute; bottom: max(18px, env(safe-area-inset-bottom)); width: 100%; text-align: center; }
  .bottom p { font-size: 11px; margin-top: 8px; }
  .transport {
    display: inline-flex; align-items: center; gap: 4px; padding: 5px; background: var(--glass);
    border: 1px solid var(--line); border-radius: 30px; backdrop-filter: blur(10px);
  }
  .transport button { border-radius: 24px; }
  .next { transform: rotate(180deg); }
  .play { background: rgba(94, 200, 255, .15); color: var(--accent-hi); }
  .sound { padding: 0 12px; font-size: 12px; color: var(--soft); }
  .sound[aria-pressed=true] { color: var(--accent-hi); }
  .progress { position: absolute; bottom: 0; height: 2px; background: var(--accent); }
  @media (prefers-reduced-motion: reduce) { .controls { transition: none; } }
  @media (max-width: 360px) {
    .launch { right: 118px; }
    .launch :global(.btn) { padding: 0 6px; }
    .launch :global(.icon) { display: none; }
    .grand { gap: 6px; padding: 12px 8px; }
  }
  @media (max-width: 345px) {
    .launch { top: 56px; left: 16px; right: auto; }
  }
</style>
