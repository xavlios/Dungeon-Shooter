// The player's best runs: what a run is worth, and the board that keeps the best of them.
// Pure logic, except for the storage that is handed in.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const VERSION = 1;
  const BEST_KEY = 'dungeon-shooter.best';
  const PLACES = 5;

  const runOf = ({ floor, kills, time, began }) => ({ floor, kills, time: Math.max(0, time - began) });

  // Sort order, the better run first: deeper, then more kills, then faster.
  const compareRuns = (a, b) => b.floor - a.floor || b.kills - a.kills || a.time - b.time;

  function clockText(seconds) {
    const all = Math.floor(seconds);
    const two = (n) => String(n).padStart(2, '0');
    const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
    return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
  }

  // A run in words, for the menu and the death screen.
  const runWords = ({ floor, kills, time }) => [`FLOOR ${floor}`, `${kills} KILL${kills === 1 ? '' : 'S'}`, clockText(time)];

  // ---- the board ----

  const isWhole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

  // A run that ended on floor 1 without a kill is nothing to beat.
  const isWorthy = (run) => !!run && isWhole(run.floor, 1, 1e6) && isWhole(run.kills, 0, 1e9)
    && Number.isFinite(run.time) && run.time >= 0 && run.time <= 1e9 && (run.floor > 1 || run.kills > 0);

  const copy = ({ floor, kills, time }) => ({ floor, kills, time });

  // Sorting keeps the order of equals, so whichever comes first in the list stays above.
  const bestOf = (runs) => runs.sort(compareRuns).slice(0, PLACES);

  // The good runs in a text; none if it cannot be read.
  function parse(text) {
    try {
      const { version, runs } = JSON.parse(text);
      return version === VERSION && Array.isArray(runs) ? runs.filter(isWorthy).map(copy) : [];
    } catch (_) {
      return [];
    }
  }

  // Storage can be missing, blocked, full or hold anything. Tabs share it, so it is read afresh each time.
  function createBoard(storage) {
    let waiting = []; // runs that the storage did not take

    // The runs in the storage, or null if it does not let us look.
    function stored() {
      try {
        return parse(storage.getItem(BEST_KEY));
      } catch (_) {
        return null;
      }
    }

    function write(runs) {
      const text = JSON.stringify({ version: VERSION, runs });
      try {
        storage.setItem(BEST_KEY, text);
      } catch (_) {
        return false;
      }
      try {
        return storage.getItem(BEST_KEY) === text; // it can be dropped without a word
      } catch (_) {
        return true; // it was taken: keeping it here as well would show it twice
      }
    }

    return {
      list: () => bestOf([...(stored() || []), ...waiting]).map(copy),

      // Returns the place of the run, or null if it did not make it.
      add(run) {
        if (!isWorthy(run)) return null;
        const mine = copy(run);
        const old = stored();
        const runs = bestOf([...(old || []), ...waiting, mine]);
        // What could not be read is not written over: there may be better runs in it.
        waiting = old && write(runs) ? [] : bestOf([...waiting, mine]);
        return runs.indexOf(mine) + 1 || null;
      },
    };
  }

  DS.runOf = runOf;
  DS.compareRuns = compareRuns;
  DS.clockText = clockText;
  DS.runWords = runWords;
  DS.createBoard = createBoard;
})(window.DS);
