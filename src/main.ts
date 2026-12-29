import { Game } from './game';
import { loadGraphics, loadSight } from './graphics/settings';
import { loadWeather } from './graphics/weather';
import { loadTime } from './graphics/time';
import { loadDamage } from './physics/damage';
import { loadHaunt } from './replay/ghosts';
import { loadStyle } from './tricks/hud';
import { adoptDefaults } from './ui/modes';
import { loadLand } from './world/rough';

adoptDefaults(); loadGraphics(); loadSight(); loadWeather(); loadTime(); loadLand(); loadDamage(); loadHaunt(); loadStyle();
const game = new Game(document.getElementById('view') as HTMLCanvasElement);
void game.init();
if (import.meta.env.DEV) (window as unknown as { game: Game }).game = game;
