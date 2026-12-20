<script lang="ts">
  import { visuals } from '../visuals';

  // Add each option alongside its renderer so every visible switch works.
  const options: { key: keyof ReturnType<typeof visuals.get>; label: string }[] = [
    { key: 'livingEarth', label: 'Living Earth' },
    { key: 'moonSurfaces', label: 'Moon surfaces' },
    { key: 'giantWeather', label: 'Gas giant weather' },
    { key: 'ringDetail', label: 'Saturn ring detail' },
    { key: 'solarActivity', label: 'Solar activity' },
    { key: 'skyDetail', label: 'Comets and deep sky' },
  ];

  let root = $state<HTMLDivElement>();
  let trigger = $state<HTMLButtonElement>();
  let open = $state(false);
  const active = $derived(options.some(o => $visuals[o.key]));

  function dismiss(event: Event) {
    if (open && !root?.contains(event.target as Node)) open = false;
  }

  function onkey(event: KeyboardEvent) {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      open = false;
      trigger?.focus();
    } else if (event.key === ' ') {
      // Space activates the focused control without pausing the simulation.
      event.stopPropagation();
    }
  }
</script>

<svelte:window onpointerdown={dismiss} onfocusin={dismiss} />

{#if options.length}
  <div class="visuals" bind:this={root} role="presentation" onkeydown={onkey}>
    <button type="button" bind:this={trigger} class:active aria-label="Visuals" title="Visuals"
      aria-expanded={open} onclick={() => (open = !open)}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        stroke-width="1.4" stroke-linecap="round" aria-hidden="true">
        <path d="M2 3h3m3 0h6M2 8h7m3 0h2M2 13h1m3 0h8"/>
        <circle cx="6.5" cy="3" r="1.5"/><circle cx="10.5" cy="8" r="1.5"/><circle cx="4.5" cy="13" r="1.5"/>
      </svg>
    </button>
    {#if open}
      <fieldset>
        <legend>Visuals</legend>
        {#each options as option}
          <label>
            <input type="checkbox" checked={$visuals[option.key]}
              onchange={e => visuals.update(v => ({ ...v, [option.key]: e.currentTarget.checked }))} />
            {option.label}
          </label>
        {/each}
      </fieldset>
    {/if}
  </div>
{/if}

<style>
  .visuals { position: relative; }
  button {
    display: grid; place-items: center; width: 30px; height: 30px; border-radius: 6px; cursor: pointer;
    background: rgba(120, 200, 255, .04); border: 1px solid var(--line); color: var(--dim);
  }
  button.active, button[aria-expanded="true"] { color: var(--accent-hi); border-color: var(--accent); background: rgba(94, 200, 255, .14); }
  button:hover, label:hover { background: rgba(120, 200, 255, .1); color: var(--text); }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  fieldset {
    position: absolute; bottom: calc(100% + 14px); left: 50%; transform: translateX(-50%);
    width: 206px; max-height: calc(100dvh - 100px); overflow: auto; padding: 8px;
    background: var(--glass-solid); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow);
  }
  legend { float: left; width: 100%; padding: 6px 8px; font: 600 10px/1 var(--mono); letter-spacing: .2em; text-transform: uppercase; color: var(--dim); }
  label { display: flex; align-items: center; gap: 10px; padding: 9px 8px; border-radius: 6px; font-size: 13px; color: var(--soft); cursor: pointer; }
  input { accent-color: var(--accent); color-scheme: dark; cursor: pointer; }
  label:has(:checked) { color: var(--accent-hi); }
  @media (max-width: 1100px) {
    .visuals { position: static; }
    fieldset { max-height: max(100px, calc(100dvh - 244px)); }
  }
</style>
