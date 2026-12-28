import BrandLogo from '../components/layout/BrandLogo';
import BackendStatus from '../components/ui/BackendStatus';
import Icon from '../components/ui/Icon';
import ThemeToggle from '../components/ui/ThemeToggle';
import type { BackendConnection } from '../hooks/useBackendConnection';
import type { ThemeMode } from '../hooks/useTheme';

export default function LandingPage({ onCreate, onJoin, connection, theme, onToggleTheme }: {
  onCreate: () => void;
  onJoin: () => void;
  connection: BackendConnection;
  theme: ThemeMode;
  onToggleTheme: () => void;
}) {
  return (
    <div className="storybook-title-screen nautanki-title-screen">
      <main className="nautanki-stage" aria-label="Nautanki League game menu">
        <BrandLogo compact className="nautanki-brand-corner" />
        <ThemeToggle theme={theme} onToggle={onToggleTheme} className="theme-toggle--landing" />

        <section className="nautanki-marquee" aria-labelledby="game-title">
          <h1 id="game-title">
            <span>NAUTANKI</span>
            <strong>LEAGUE</strong>
          </h1>
        </section>

        <nav className="nautanki-menu" aria-label="Main game menu">
          <button className="nautanki-menu-button nautanki-create" onClick={onCreate}>
            <Icon name="home" size={29} />
            <span>CREATE ROOM</span>
          </button>
          <button className="nautanki-menu-button nautanki-join" onClick={onJoin}>
            <Icon name="door" size={29} />
            <span>JOIN ROOM</span>
          </button>
          <button className="nautanki-menu-button nautanki-start" onClick={onCreate} aria-label="Start a new game by creating a room">
            <Icon name="play" size={31} />
            <span>START GAME</span>
          </button>
        </nav>

        <div className="nautanki-connection" aria-label="Game server connection status">
          <span className="nautanki-connection-label">LIVE GAME</span>
          <BackendStatus connection={connection} />
        </div>
      </main>
    </div>
  );
}
