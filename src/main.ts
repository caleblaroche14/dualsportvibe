import { Game } from './game';

const game = new Game(document.getElementById('view') as HTMLCanvasElement);
void game.init();
if (import.meta.env.DEV) (window as unknown as { game: Game }).game = game;
