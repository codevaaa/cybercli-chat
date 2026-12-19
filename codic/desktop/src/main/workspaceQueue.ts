// Shared across the main process. Never persist queued commands across restarts.
export class WorkspaceQueue {
  private running = 0
  private waiting: Array<{ start(): void; cancel(): void; owner?: number }> = []
  constructor(private slots = 6, private maxWaiting = 12, private maxWaitMs = 15000) {}

  status(owner?: number) {
    return {
      running: this.running, slots: this.slots, queued: this.waiting.length,
      positions: this.waiting.flatMap((job, index) => owner !== undefined && job.owner === owner ? [index + 1] : []),
    }
  }

  cancel(owner?: number) {
    for (const job of [...this.waiting]) if (owner === undefined || job.owner === owner) job.cancel()
  }

  run<T>(task: () => Promise<T>, owner?: number): Promise<T> {
    if (this.waiting.length >= this.maxWaiting) return Promise.reject(new Error('Workspace queue is full. Retry shortly.'))
    return new Promise<T>((resolve, reject) => {
      let expiry: ReturnType<typeof setTimeout> | undefined
      const job = {
        owner,
        start: () => {
          clearTimeout(expiry)
          this.running++
          const execute = async () => {
            try { resolve(await task()) }
            catch (error) { reject(error) }
            finally {
              this.running--
              this.waiting.shift()?.start()
            }
          }
          void execute()
        },
        cancel: () => {
          const index = this.waiting.indexOf(job)
          if (index < 0) return
          this.waiting.splice(index, 1)
          clearTimeout(expiry)
          reject(new Error('Workspace request canceled or queue wait expired.'))
        },
      }
      if (this.running < this.slots) return job.start()
      this.waiting.push(job)
      expiry = setTimeout(job.cancel, this.maxWaitMs)
    })
  }
}
