/** Runs `work` on each item, at most `parallelism` at a time. Stops starting new items once one fails. */
export async function forEachInParallel<T>(items: readonly T[], parallelism: number, work: (item: T) => Promise<void>) {
  const queue = [...items];
  let hasFailed = false;
  const workThroughQueue = async (): Promise<void> => {
    if (hasFailed || queue.length === 0) return;
    try {
      await work(queue.shift() as T);
    } catch (error) {
      hasFailed = true;
      throw error;
    }
    return workThroughQueue();
  };
  await Promise.all(Array.from({ length: parallelism }, workThroughQueue));
}
