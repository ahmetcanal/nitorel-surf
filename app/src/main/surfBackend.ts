import { isWindows } from '@deta/utils'
import { spawn, type ChildProcess, execFileSync } from 'child_process'

import EventEmitter from 'events'
import { basename } from 'path'
import { createInterface } from 'node:readline'

export class SurfBackendServerManager extends EventEmitter {
  private process: ChildProcess | null = null
  private isShuttingDown = false
  private lastKnownHealth = false
  private restartAttempts = 0
  private readonly maxRestartAttempts = 5
  private readonly restartDelay = 1000
  private restartTimer: ReturnType<typeof setTimeout> | null = null

  private readonly startTimeout = 5000
  private startTimer: ReturnType<typeof setTimeout> | null = null
  private startPromise: Promise<void> | null = null
  private startResolve: (() => void) | null = null
  private startReject: ((reason: Error) => void) | null = null

  constructor(
    private readonly serverPath: string,
    private readonly args: string[],
    private readonly options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
  ) {
    super()
  }

  public get isHealthy(): boolean {
    return this.lastKnownHealth
  }

  start(): void {
    if (this.process) {
      this.emit('warn', 'surf backend server is already running')
      return
    }

    this.cancelRestart()
    this.isShuttingDown = false
    this.killExistingProcess()
    this.initializeStartPromise()
    this.spawnProcess()
  }

  waitForStart(): Promise<void> {
    if (!this.startPromise) throw new Error('server has not been started')
    return this.startPromise
  }

  private settleStart(error?: Error): void {
    if (this.startTimer !== null) clearTimeout(this.startTimer)
    this.startTimer = null
    const resolve = this.startResolve
    const reject = this.startReject
    this.startResolve = null
    this.startReject = null
    if (error) reject?.(error)
    else resolve?.()
  }

  private initializeStartPromise(): void {
    this.startPromise = new Promise((resolve, reject) => {
      this.startResolve = resolve
      this.startReject = reject
      this.startTimer = setTimeout(() => {
        this.settleStart(new Error('server startup timed out'))
      }, this.startTimeout)
    })
    // Automatic restart has no external waiter, so report the failure here.
    // waitForStart still returns the original promise, including its rejection.
    this.startPromise.catch((error) => {
      console.error('[surf-backend] server failed to start', error)
    })
  }

  private cancelRestart(): void {
    if (this.restartTimer !== null) clearTimeout(this.restartTimer)
    this.restartTimer = null
  }

  stop(): void {
    this.isShuttingDown = true
    this.cancelRestart()
    this.settleStart(new Error('server stopped before becoming ready'))
    const child = this.process
    this.process = null
    this.startPromise = null
    const wasHealthy = this.lastKnownHealth
    this.lastKnownHealth = false
    child?.kill()
    if (child || wasHealthy) this.emit('close', null)
  }

  restart(): void {
    this.stop()
    this.restartAttempts = 0
    this.start()
  }

  private spawnProcess(): void {
    const child = spawn(this.serverPath, this.args, { ...this.options })
    this.process = child

    if (child.stdout) {
      const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity })
      stdout.on('line', (line) => {
        if (this.process !== child) return
        if (line === 'NITOREL_BACKEND_READY_V1' && !this.lastKnownHealth) {
          this.restartAttempts = 0
          this.lastKnownHealth = true
          this.emit('ready')
          this.settleStart()
        }
        this.emit('stdout', line)
      })
    }

    child.stderr?.on('data', (data: string) => {
      if (this.process !== child) return
      data
        .toString()
        .trimEnd()
        .split('\n')
        .forEach((line) => this.emit('stderr', line))
    })

    // close also fires when spawn fails, unlike exit.
    child.on('close', (exit, signal) => {
      if (this.process !== child) return
      this.process = null
      this.lastKnownHealth = false
      this.settleStart(new Error('server process exited before becoming ready'))

      this.emit('close', exit)
      if (exit) this.emit('exit', exit)
      if (signal) this.emit('signal', signal)

      if (!this.isShuttingDown && !this.process) this.handleUnexpectedExit()
    })

    child.on('error', (error) => {
      if (this.process !== child) return
      this.settleStart(error)
      this.emit('error', error)
    })

    this.emit('start')
  }

  private handleUnexpectedExit(): void {
    if (this.isShuttingDown || this.restartTimer !== null) return
    if (this.restartAttempts < this.maxRestartAttempts) {
      this.restartAttempts++
      this.emit(
        'warn',
        `surf backend server exited. restarting in ${this.restartDelay / 1000} seconds`
      )
      if (this.isShuttingDown || this.process) return
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null
        if (!this.isShuttingDown && !this.process) this.start()
      }, this.restartDelay)
    } else {
      this.emit(
        'error',
        'max restart attempts reached. surf backend server will not restart automatically'
      )
    }
  }

  private killExistingProcess(): void {
    try {
      const processName = basename(this.serverPath)
      if (isWindows()) {
        execFileSync('taskkill', ['/F', '/IM', processName, '/T'])
      } else {
        execFileSync('pkill', ['-x', processName])
      }
      this.emit('info', 'killed existing surf backend server process')
    } catch (error) {
      // pkill exits 1 and taskkill 128 when nothing matched; any other failure
      // (tool missing, permission denied) is real and must be visible.
      const status = (error as { status?: number }).status
      if (status === (isWindows() ? 128 : 1)) {
        this.emit('info', 'no existing surf backend server process found')
      } else {
        this.emit('warn', `failed to kill existing surf backend server process: ${String(error)}`)
      }
    }
  }
}
