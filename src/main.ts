import { Game } from './game';
import { loadGraphics } from './graphics/settings';
import { loadWeather } from './graphics/weather';
import { adoptDefaults } from './ui/modes';

adoptDefaults(); loadGraphics(); loadWeather();
const game = new Game(document.getElementById('view') as HTMLCanvasElement);
void game.init();
if (import.meta.env.DEV) (window as unknown as { game: Game }).game = game;
