<script lang="ts">
  import { onMount } from 'svelte';
  import TvView from './routes/TvView.svelte';
  import PlayView from './routes/PlayView.svelte';
  import AppIcon from './components/ui/AppIcon.svelte';

  let pathname = $state(window.location.pathname);

  function navigate(path: string) {
    window.history.pushState({}, '', path);
    pathname = path;
  }

  onMount(() => {
    const onPop = () => {
      pathname = window.location.pathname;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });
</script>

{#if pathname.startsWith('/tv')}
  <TvView />
{:else if pathname.startsWith('/play')}
  <PlayView />
{:else}
  <div class="landing">
    <div class="landing-card">
      <div class="logo-badge">ACTIVITY</div>
      <h1>Magyar Party Kiadás</h1>
      <p>Válaszd ki, hogy ez az eszköz a nappali TV-je vagy játékos telefon!</p>

      <div class="landing-buttons">
        <button type="button" class="choice tv" onclick={() => navigate('/tv')}>
          <span class="choice-icon"><AppIcon name="tv" size={38} /></span>
          <strong>TV / Játéktábla megnyitása</strong>
          <small>Tábla, időzítő, élő rajztábla és QR-kód</small>
        </button>

        <button type="button" class="choice play" onclick={() => navigate('/play')}>
          <span class="choice-icon"><AppIcon name="phone" size={38} /></span>
          <strong>Csatlakozás telefonnal</strong>
          <small>Titkos feladványok, rajzolás és Host vezérlés</small>
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .landing {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: radial-gradient(circle at top, #b91c1c 0%, #111827 72%);
  }

  .landing-card {
    background: rgba(17, 24, 39, 0.94);
    border: 4px solid #f7d117;
    border-radius: 28px;
    padding: 36px 30px;
    max-width: 560px;
    width: 100%;
    text-align: center;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
  }

  .logo-badge {
    display: inline-block;
    font-size: 2.2rem;
    font-weight: 900;
    letter-spacing: 3px;
    color: #f7d117;
    text-shadow: 0 3px 0 #0e7490;
    margin-bottom: 6px;
  }

  h1 {
    margin: 0 0 8px;
    font-size: 1.5rem;
  }

  p {
    margin: 0 0 24px;
    color: #cbd5e1;
  }

  .landing-buttons {
    display: grid;
    gap: 14px;
  }

  .choice {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 22px 18px;
    border-radius: 18px;
    border: 2px solid transparent;
    color: #fff;
    transition: transform 0.15s ease;
  }

  .choice:hover {
    transform: translateY(-2px);
  }

  .choice.tv {
    background: linear-gradient(135deg, #d6331b, #991b1b);
    border-color: #f7d117;
  }

  .choice.play {
    background: linear-gradient(135deg, #0284c7, #1d4ed8);
    border-color: #7dd3fc;
  }

  .choice-icon {
    color: #fef08a;
  }

  .choice strong {
    font-size: 1.15rem;
  }

  .choice small {
    color: rgba(255, 255, 255, 0.85);
  }
</style>
