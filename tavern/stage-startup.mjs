export function createStageStartup({ available, mount, waiting = () => {}, report, clearReport, schedule, cancel, retries = 60 }) {
  let timer = null;
  let remaining = 0;
  let stage = null;
  let stopped = false;
  let paused = false;

  function clearTimer() {
    if (timer !== null) cancel(timer);
    timer = null;
  }

  function check() {
    timer = null;
    if (stopped || paused || stage) return;
    try {
      if (available()) {
        stage = mount();
        clearReport();
        return;
      }
    } catch (error) {
      report(error);
      return;
    }
    if (stopped || paused) return;
    if (remaining > 0) {
      if (remaining === retries) waiting();
      remaining--;
      timer = schedule(check);
    } else {
      report();
    }
  }

  function retry() {
    if (stopped || paused || stage) return;
    clearTimer();
    remaining = retries;
    check();
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimer();
    clearReport();
    stage?.dispose();
  }

  return {
    retry,
    stop,
    pageHide(persisted) {
      if (!persisted) return stop();
      paused = true;
      clearTimer();
    },
    pageShow() {
      if (stopped) return;
      paused = false;
      if (stage) stage.resume();
      else retry();
    },
  };
}
