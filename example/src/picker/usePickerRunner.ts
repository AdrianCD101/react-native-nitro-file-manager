import { useEffect, useRef, useState } from "react";

export type LogEntry = { key: string; title: string; lines: Array<string>; error?: boolean };

export type PickerAction = (onProgress: (lines: Array<string>) => void) => Promise<Array<string>>;

export type PickStarter = <T>(start: (signal: AbortSignal) => Promise<T>) => Promise<T>;

/**
 * Serialises a screen's driver actions (even on rapid taps), keeps a bounded log, and
 * binds one AbortController per pick so the chooser can be cancelled from the screen.
 * `mounted` guards every setState issued after an await.
 */
export function usePickerRunner() {
  const [log, setLog] = useState<Array<LogEntry>>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  const pickerController = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      const controller = pickerController.current;
      pickerController.current = undefined;
      controller?.abort();
    };
  }, []);

  const report = (title: string, lines: Array<string>, error = false) => {
    if (!mounted.current) {
      return;
    }

    setLog((entries) =>
      [{ key: `${Date.now()}-${entries.length}`, title, lines, error }, ...entries].slice(0, 8),
    );
  };

  const run = async (title: string, action: PickerAction) => {
    if (running.current) {
      return;
    }

    running.current = true;
    setIsRunning(true);
    let collected: Array<string> = [];

    try {
      report(title, await action((lines) => (collected = lines)));
    } catch (error) {
      report(title, [...collected, error instanceof Error ? error.message : String(error)], true);
    } finally {
      running.current = false;

      if (mounted.current) {
        setIsRunning(false);
      }
    }
  };

  const pick: PickStarter = async (start) => {
    const controller = new AbortController();
    pickerController.current = controller;
    setIsPicking(true);

    try {
      // Await native settlement: a JS Promise race could override committed success.
      return await start(controller.signal);
    } finally {
      if (pickerController.current === controller) {
        pickerController.current = undefined;

        if (mounted.current) {
          setIsPicking(false);
        }
      }
    }
  };

  const cancelPick = () => {
    const controller = pickerController.current;

    if (controller === undefined || controller.signal.aborted) {
      return false;
    }

    controller.abort();

    return true;
  };

  return { log, isRunning, isPicking, mounted, report, run, pick, cancelPick };
}
