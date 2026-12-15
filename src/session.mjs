import { action, delay, describe, needsReview, ocrTarget, visibleOnly } from './actions.mjs'
import { Activity } from './activity.mjs'
import { quickPlan } from './fast.mjs'
import { planLocal, withdrawn } from './local.mjs'

export const defaults = Object.freeze({
  desktop: false,
  mode: 'local',
  speed: 'normal',
  instructions: '',
  guide: false,
  fastClicks: false,
  quick: true,
  localOcr: false,
  region: null,
})

// One owner of the actuator at a time. Every await that can outlive its request
// is followed by an abort check, even for providers that ignore cancellation.
export class Session {
  constructor(host, publish) {
    this.host = host
    this.publish = publish
    this.config = { ...defaults }
    this.state = { phase: 'idle', text: '', step: 0 }
    this.memory = []
    this.seq = 0
    this.escAt = -Infinity
  }

  update(phase, text, extra = {}) {
    this.task?.activity.change(phase, extra.kind)
    if (this.task && ['done', 'error', 'idle'].includes(phase)) extra.report = this.task.activity.report()
    this.state = { phase, text, step: this.task?.history.length ?? 0, ...extra }
    this.publish(this.state)
  }

  interrupt() {
    this.controller?.abort()
    this.controller = null
    this.approval = null
    this.host.cancel?.()
  }

  stop(message = '已停止') {
    this.scroll = null
    this.interrupt()
    this.update('idle', message)
    this.task = null
  }

  forget() {
    this.stop('已重置记忆')
    this.memory.length = 0
    this.host.forget?.()
  }

  escape(now = performance.now()) {
    if (now - this.escAt <= 1000 && now >= this.escAt) {
      this.escAt = -Infinity
      this.stop()
      this.host.exit?.()
      return
    }
    this.escAt = now
    this.stop('再按一次 Esc 退出')
  }

  takeOver(reason = '已由你接管') {
    if (!this.controller || !this.task) return
    this.interrupt()
    this.update('paused', reason)
  }

  resume() {
    if (this.state.phase !== 'paused' || !this.task) return
    if (this.task.external) return this.stop('外部操作已中断，请重新下令')
    // The user may have changed the world. Re-observe instead of continuing a
    // model's stale coordinates. Offline commands retain their pending steps.
    if (!this.task.local) this.task.pending = []
    // The click may have been cancelled before focus changed. Do not let
    // a subsequent type step run in a different window or silently skip it.
    else if (this.task.clickInFlight) return this.stop('点击已中断，请重新下令')
    return this.advance()
  }

  review(id, accept) {
    if (!this.approval || this.approval.id !== id) return
    if (!accept) return this.stop('已取消操作')
    const { resolve } = this.approval
    this.approval = null
    resolve()
  }

  ask(a, signal) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq
      const cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel, { once: true })
      this.approval = {
        id,
        resolve() {
          signal.removeEventListener('abort', cancel)
          resolve()
        },
      }
      this.update('review', describe(a), { id, review: a.review || '' })
    })
  }

  submit(text, { voice = false } = {}) {
    text = text.trim()
    if (!text || text.length > 2500) return this.stop('请输入 1 到 2500 个字符')
    if (
      /^(停止|停下|取消|stop|cancel)[。.!！]?$/i.test(text) ||
      (this.config.mode === 'local' && withdrawn(text))
    )
      return this.stop()
    if (/^(继续|resume)[。.!！]?$/i.test(text) && this.state.phase === 'paused') return this.resume()
    const prev = this.task
    this.interrupt()
    if (prev) this.remember(prev, '已被新指令打断')
    const previous = this.scroll
    this.scroll = null
    this.task = {
      activity: new Activity(),
      goal: text,
      voice,
      history: [],
      pending: [],
      rounds: 0,
      local: this.config.mode === 'local',
    }
    // A local follow-up can only use the immediately preceding scroll. Never
    // include its direction or timestamp in the task given to a model planner.
    return this.advance(previous)
  }

  submitActions(list, goal = 'MCP action') {
    if (!Array.isArray(list) || !list.length || list.length > 8) {
      throw Error('每次必须提供 1 到 8 个动作')
    }
    const validated = list.map(action)
    if (validated.slice(0, -1).some((a) => a.name === 'done')) {
      throw Error('结束动作必须排在最后')
    }
    if (this.config.guide && validated.some((a) => !visibleOnly.has(a.name))) {
      throw Error('仅标注模式下不能操作界面，请改用“圈出”或“指出”')
    }
    const prev = this.task
    this.interrupt()
    if (prev) this.remember(prev, '已被新指令打断')
    this.scroll = null
    this.task = {
      activity: new Activity(),
      goal: String(goal || 'MCP action').slice(0, 200),
      voice: false,
      history: [],
      pending: validated.at(-1)?.name === 'done' ? validated : [...validated, { name: 'done', text: '已完成' }],
      rounds: 1,
      local: true,
      external: true,
    }
    return this.advance()
  }

  remember(task, result) {
    if (task.local && this.config.mode !== 'local') return
    this.memory.push({ goal: task.goal, actions: task.history.slice(-5).map(describe), result })
    if (this.memory.length > 4) this.memory.shift()
  }

  async advance(previous) {
    const cfg = { ...this.config }
    const task = this.task
    const controller = (this.controller = new AbortController())
    const { signal } = controller
    try {
      while (true) {
        signal.throwIfAborted()
        if (!task.pending.length) {
          if (++task.rounds > 12) throw Error('达到 12 轮上限，请确认进度后再继续')
          this.update('thinking', task.goal)
          task.activity.route = 'local'
          const quick = task.rounds === 1 ? quickPlan(task.goal, cfg, previous) : null
          task.local = cfg.mode === 'local' || !!quick
          if (!task.local) task.activity.route = cfg.mode
          const next =
            quick ??
            (task.local
              ? planLocal(task.goal, this.host.anchors?.())
              : await this.host.plan({ ...task, memory: this.memory.slice(), config: cfg }, signal))
          signal.throwIfAborted()
          task.pending = task.local ? next : next.map(action)
          if (!task.pending.length) throw Error('没有可执行的动作')
          if (!task.local) {
            // Guard multi-step loops too (click, select all, type, repeat).
            const batch = task.pending.map(describe)
            const signature = JSON.stringify(batch)
            if (task.previousBatch === signature && task.repeatedBatch)
              throw Error('检测到连续重复的动作，请接管或换个说法')
            task.repeatedBatch = task.previousBatch === signature
            task.previousBatch = signature
          }
          if (
            cfg.guide &&
            task.pending.some((a) => !visibleOnly.has(a.name === 'locate' ? a.gesture : a.name))
          ) {
            throw Error('仅标注模式下不能操作界面，请改用“圈出”或“指出”')
          }
        }
        let a = task.pending[0]
        if (a.name === 'locate') {
          if (!cfg.desktop || !cfg.localOcr) throw Error('请在设置中启用本地文字定位')
          this.update('thinking', a.label)
          a = action(await this.host.locate(a, signal))
          signal.throwIfAborted()
          if (a.name !== task.pending[0].gesture) throw Error('文字定位结果无效')
        }
        if (a.name === 'done') {
          if (task.local && !task.external && task.history.length === 1 && task.history[0].name === 'scroll')
            this.scroll = { direction: Math.sign(task.history[0].dy), time: performance.now() }
          this.remember(task, a.text)
          this.update('done', a.text)
          this.controller = this.task = null
          return
        }
        if (task.history.length >= 36) throw Error('已达到 36 步上限')
        const last = task.history.slice(-2)
        if (!task.local && last.length === 2 && last.every((old) => describe(old) === describe(a))) {
          throw Error('检测到连续重复的动作，请接管或换个说法')
        }
        if (needsReview(a, cfg)) {
          this.host.preview?.(a)
          await this.ask(a, signal)
          signal.throwIfAborted()
        }
        this.update('running', describe(a), { kind: a.name })
        signal.throwIfAborted()
        // Dequeue before dispatch so a partially delivered key or drag isn't replayed.
        task.clickInFlight = !!a[ocrTarget] || ['click', 'doubleClick', 'rightClick'].includes(a.name)
        task.pending.shift()
        if (a.name === 'wait') await delay(a.ms, signal)
        else await this.host.perform(a, cfg, signal)
        signal.throwIfAborted()
        task.clickInFlight = false
        task.history.push(a)
        // An explicit wait already settled the screen for the next observation.
        if (
          a.name !== 'wait' &&
          ((!task.local && !task.pending.length) || task.pending[0]?.name === 'locate')
        ) {
          const simple = ['move', 'type', 'mark', 'clear'].includes(a.name)
          await delay(cfg.speed === 'fast' && simple ? 72 : 160, signal)
        }
      }
    } catch (error) {
      if (signal.aborted) return
      this.interrupt()
      this.update('error', error.message || '操作中断')
      this.task = null
    }
  }
}
