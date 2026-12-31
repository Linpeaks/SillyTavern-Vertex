import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);

/** Pair only our own opt-in acquisitions. Overlapping requests share one lock. */
export function createTaskWake(enabled = process.env.LINPEAK_TASK_WAKELOCK === '1', run = name => execute(name, [], { timeout: 5000 })) {
    let active = 0;
    let held = false;
    let changes = Promise.resolve();
    function sync() {
        changes = changes.then(async () => {
            const wanted = active > 0;
            if (held === wanted) return;
            try {
                await run(wanted ? 'termux-wake-lock' : 'termux-wake-unlock');
                held = wanted;
            } catch (error) {
                console.warn('Termux generation wake lock unavailable:', error.code || error.name);
            }
        });
        return changes;
    }
    return () => {
        if (!enabled) return () => {};
        active++;
        void sync();
        let released = false;
        return () => {
            if (!released) {
                active--;
                released = true;
            }
            return sync();
        };
    };
}
