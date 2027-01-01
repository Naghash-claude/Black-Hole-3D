/* Все игры в том порядке, в каком они стоят в меню. Ключ — команда и id в кнопках. */
import { wordle } from './wordle.js';
import { ttt, ttt2, five, four } from './lines.js';
import { checkers } from './checkers.js';
import { chess } from './chess.js';
import { reversi } from './reversi.js';
import { battleship } from './battleship.js';
import { durak } from './durak.js';
import { rps } from './rps.js';
import { words } from './words.js';
import { quiz } from './quiz.js';
import { bulls } from './bulls.js';
import { memory } from './memory.js';
import { mines } from './mines.js';
import { dots } from './dots.js';
import { sports } from './sports.js';

export const GAMES = {
  wordle, ttt, ttt2, five, four, checkers, chess, battleship, reversi, durak, rps, words, quiz, bulls, memory, mines, dots, sports
};
