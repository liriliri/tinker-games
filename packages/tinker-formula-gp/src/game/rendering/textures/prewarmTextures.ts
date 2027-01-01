import { assets } from 'tinker-share/lib/models/assets'
import {
  FIXED_TEXTURE_JOBS,
  getTextureJob,
  releaseBakedTexture,
  type TextureRequest,
} from './textureJobs'

import { enqueuePreparation } from '../../preparationQueue'

class TextureBaker {
  private readonly tasks = new Map<
    string,
    {
      ready: Promise<void>
      prioritize(priority: number): void
      cancelQueued(): void
    }
  >()
  private closed = false

  enqueue(
    requests: TextureRequest[],
    priority = false,
    progress?: (completed: number, total: number) => void,
  ): Promise<void> {
    if (this.closed || typeof Worker === 'undefined') return Promise.resolve()
    const jobs = requests.map((request) => {
      const job = getTextureJob(request)
      if (assets.has(job.key)) return Promise.resolve()
      const existing = this.tasks.get(job.key)
      if (existing) {
        if (priority) existing.prioritize(1)
        return existing.ready
      }
      const task = enqueuePreparation(
        { kind: 'texture', texture: request },
        priority ? 1 : 0,
      )
      const ready = task.ready
        .then(({ texture }) => {
          try {
            if (!this.closed) job.install(texture)
          } finally {
            releaseBakedTexture(texture)
          }
        })
        .catch(() => {
          // Normal material creation covers missed prewarm jobs.
          this.tasks.delete(job.key)
        })
      this.tasks.set(job.key, { ...task, ready })
      return ready
    })
    if (!progress) return Promise.all(jobs).then(() => {})
    let completed = 0
    progress(completed, jobs.length)
    return Promise.all(
      jobs.map((job) => job.then(() => progress(++completed, jobs.length))),
    ).then(() => {})
  }

  dispose(): void {
    this.closed = true
    for (const task of this.tasks.values()) task.cancelQueued()
    this.tasks.clear()
  }
}

function textureBaker(): TextureBaker {
  return assets.get(
    'texture-baker',
    () => new TextureBaker(),
    (baker) => baker.dispose(),
  )
}

const TITLE_KEYS = new Set([
  'livery/bodySurface',
  'mat:flakeNormal',
  'wheels/tyremaps/soft',
  'tex:controls/gear/1',
  'tyre rubber',
  'aluminium',
  'titanium',
  'brakes',
])

export function prewarmTitleTextures(
  driver: number,
  livery: number,
): Promise<void> {
  const requests: TextureRequest[] = FIXED_TEXTURE_JOBS.flatMap(
    ({ key }, index) => (TITLE_KEYS.has(key) ? [index] : []),
  )
  requests.unshift({ driver, livery })
  return textureBaker().enqueue(requests, true)
}

export function prewarmTextures(
  player?: { driver: number; livery: number },
  progress?: (completed: number, total: number) => void,
): Promise<void> {
  const baker = textureBaker()
  const requests: TextureRequest[] = FIXED_TEXTURE_JOBS.map((_, index) => index)
  if (player) {
    const playerRequest = { ...player, highResolution: true }
    void baker.enqueue([playerRequest], true)
    requests.push(playerRequest)
  }
  return baker.enqueue(requests, false, progress)
}

export function prewarmPlayerLivery(
  driver: number,
  livery: number,
): Promise<void> {
  return textureBaker().enqueue([{ driver, livery }], true)
}
