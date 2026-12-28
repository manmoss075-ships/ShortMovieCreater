import { ref } from 'vue'
import * as Tone from 'tone'
import {
  audioStartsAt,
  auditionGain,
  encodeWav,
  exportSeconds,
  fadeOut,
  findTrack,
  hitsAt,
  INSTRUMENT_IDS,
  INSTRUMENTS,
  scopeSteps,
  STEPS_PER_BEAT,
  stepSeconds,
  type AudioStart,
  type BeatState,
  type ExportLength,
  type PlayScope,
  type RowState,
} from '../modules/beat.ts'
import type { BeatInstrument, BeatStep } from '../types/api.ts'

// 書き出す WAV の形
const EXPORT_SAMPLE_RATE = 44100
const EXPORT_CHANNELS = 2
// 書き出しの終わりを絞る長さ（秒）
const EXPORT_FADE_SECONDS = 0.03
// 全体の音量（dB）。どの音も最大の大きさで作ってあり、何行も同時に鳴ると足し合わさって大きくなるので、
// 先に下げてからリミッターで頭を抑える（リミッターだけで抑えると、つぶれて歪む）
const MASTER_DB = -9
const LIMITER_DB = -1

// 1行ぶんの音を鳴らす部品
type Voice = {
  instrument: BeatInstrument
  volume: Tone.Volume
  play(step: BeatStep, time: number): void
  dispose(): void
}

// 同梱の音（frontend/public/beat-samples/）は、最初に鳴らすときに1回だけ読み込む
let buffersPromise: Promise<Tone.ToneAudioBuffers> | null = null

function loadBuffers(): Promise<Tone.ToneAudioBuffers> {
  buffersPromise ??= new Promise<Tone.ToneAudioBuffers>((resolve, reject) => {
    const buffers: Tone.ToneAudioBuffers = new Tone.ToneAudioBuffers({
      urls: Object.fromEntries(INSTRUMENT_IDS.map((id) => [id, INSTRUMENTS[id].file])),
      baseUrl: '/beat-samples/',
      onload: () => resolve(buffers),
      onerror: (error) => reject(error),
    })
  }).catch((error: unknown) => {
    // 次に押したときに読み込み直せるようにする
    buffersPromise = null
    throw error
  })
  return buffersPromise
}

// 今の Tone.js の音の場（画面で鳴らすときと、書き出すとき）に、1行ぶんの部品を作る
function createVoice(instrument: BeatInstrument, buffers: Tone.ToneAudioBuffers, output: Tone.ToneAudioNode): Voice {
  const info = INSTRUMENTS[instrument]
  const volume = new Tone.Volume().connect(output)
  const buffer = buffers.get(instrument)
  if (info.root) {
    // ファイルの音を速く・遅く再生して、ほかの高さを作る
    const sampler = new Tone.Sampler({ urls: { [info.root]: buffer }, release: 0.05 }).connect(volume)
    return {
      instrument,
      volume,
      play(step, time) {
        if (info.mono) sampler.releaseAll(time)
        sampler.triggerAttack(step.note ?? info.defaultNote, time)
      },
      dispose() {
        sampler.dispose()
        volume.dispose()
      },
    }
  }
  const player = new Tone.Player(buffer).connect(volume)
  return {
    instrument,
    volume,
    play(_step, time) {
      player.start(time)
    },
    dispose() {
      player.dispose()
      volume.dispose()
    },
  }
}

// 全部の行の音が集まる出口。全体の音量を下げ、リミッターを通して出す
function createOutput(): Tone.Volume {
  const limiter = new Tone.Limiter(LIMITER_DB).toDestination()
  return new Tone.Volume(MASTER_DB).connect(limiter)
}

function setVolume(voice: Voice, volume: number) {
  voice.volume.mute = volume <= 0
  if (volume > 0) voice.volume.volume.value = Tone.gainToDb(volume)
}

// 音声の素材（Audio Clip で鳴らすもの）は、最初に鳴らすときに1回だけ読み込む。読めなければ（消えた素材）null
const audioBuffers = new Map<string, Promise<Tone.ToneAudioBuffer | null>>()

export function loadAudioBuffer(assetId: string): Promise<Tone.ToneAudioBuffer | null> {
  let buffer = audioBuffers.get(assetId)
  if (!buffer) {
    buffer = new Tone.ToneAudioBuffer().load(`/api/assets/${assetId}/file`).catch(() => {
      // 次に鳴らすときに読み込み直せるようにする
      audioBuffers.delete(assetId)
      return null
    })
    audioBuffers.set(assetId, buffer)
  }
  return buffer
}

// ビートの中の Audio Clip が指す素材を、すべて読み込んでおく
async function loadClipAudio(beat: BeatState): Promise<Map<string, Tone.ToneAudioBuffer>> {
  const ids = [...new Set(beat.tracks.flatMap((track) => track.clips.flatMap((clip) => (clip.asset_id ? [clip.asset_id] : []))))]
  const loaded = new Map<string, Tone.ToneAudioBuffer>()
  for (const [index, buffer] of (await Promise.all(ids.map(loadAudioBuffer))).entries()) {
    if (buffer) loaded.set(ids[index], buffer)
  }
  return loaded
}

// 音声の Clip を time から鳴らす。素材が読めなければ鳴らさない。鳴り終わったら片付ける
function startAudio(start: AudioStart, buffers: Map<string, Tone.ToneAudioBuffer>, output: Tone.ToneAudioNode, time: number): Tone.Player | null {
  const buffer = buffers.get(start.assetId)
  if (!buffer || start.offset >= buffer.duration) return null
  const player = new Tone.Player(buffer).connect(output)
  player.volume.value = Tone.gainToDb(start.gain)
  player.start(time, start.offset, Math.min(start.seconds, buffer.duration - start.offset))
  return player
}

// ビートを鳴らす・WAV に書き出す。getBeat・getScope は鳴らしている間も毎マス読み直すので、
// 再生中にマスや音量を変えると、次に鳴るマスから反映される。getScope は、アレンジ全体を鳴らすか、
// 1つのパターンだけを繰り返すか
export function useBeatAudio(getBeat: () => BeatState, getScope: () => PlayScope) {
  const playing = ref(false)
  // 鳴っているマスの番号（アレンジ全体なら Timeline の頭から、パターンならパターンの頭から）。止まっているときは -1
  const currentStep = ref(-1)
  // 鳴らしている音声の Clip。止めたら一緒に止める
  const players = new Set<Tone.Player>()
  const loading = ref(false)

  const voices = new Map<string, Voice>()
  let output: Tone.Volume | null = null
  let repeatId: number | null = null

  // 行ごとの部品。行の音を変えたら作り直す。gain は鳴らす大きさ（行と Track の音量をかけたもの）
  function voiceFor(row: RowState, buffers: Tone.ToneAudioBuffers, gain: number): Voice {
    output ??= createOutput()
    let voice = voices.get(row.key)
    if (!voice || voice.instrument !== row.instrument) {
      voice?.dispose()
      voice = createVoice(row.instrument, buffers, output)
      voices.set(row.key, voice)
    }
    setVolume(voice, gain)
    return voice
  }

  // 音を鳴らせるようにする。ブラウザーは、利用者が押したときにしか音を出させないので、ボタンから呼ぶ
  async function prepare(): Promise<Tone.ToneAudioBuffers> {
    loading.value = true
    try {
      await Tone.start()
      return await loadBuffers()
    } finally {
      loading.value = false
    }
  }

  // 再生を始めた位置（マス）。鳴らすマスは、ここから数える
  let startStep = 0

  // 今の再生位置（マス）。transport の経過から数える
  function stepAt(time: number): number {
    const transport = Tone.getTransport()
    const total = scopeSteps(getBeat(), getScope())
    return (startStep + Math.round(transport.getTicksAtTime(time) / (transport.PPQ / STEPS_PER_BEAT))) % total
  }

  // from のマスから鳴らす（そこから先を、1回分の終わりで頭に戻って繰り返す）
  async function play(from = 0) {
    const buffers = await prepare()
    const clipAudio = await loadClipAudio(getBeat())
    stop()
    const transport = Tone.getTransport()
    transport.position = 0
    transport.bpm.value = getBeat().bpm
    startStep = Math.max(0, Math.round(from)) % scopeSteps(getBeat(), getScope())
    let first = true
    output ??= createOutput()
    const out = output
    repeatId = transport.scheduleRepeat(
      (time) => {
        const beat = getBeat()
        const scope = getScope()
        const step = stepAt(time)
        // ミュートの Track・ソロでない Track の行は入っていない
        for (const hit of hitsAt(beat, scope, step)) voiceFor(hit.row, buffers, hit.gain).play(hit.note, time)
        // 音声の Clip は、始まるマスで鳴らし始める（鳴らし始めたマスでは、かかっている Clip を途中から）
        for (const start of audioStartsAt(beat, scope, step, first)) {
          const player = startAudio(start, clipAudio, out, time)
          if (player) {
            players.add(player)
            player.onstop = () => {
              players.delete(player)
              player.dispose()
            }
          }
        }
        first = false
        // 鳴った瞬間に画面の印を動かす
        Tone.getDraw().schedule(() => {
          if (playing.value) currentStep.value = step
        }, time)
      },
      '32n',
      0,
    )
    transport.start('+0.05')
    playing.value = true
  }

  function stop() {
    const transport = Tone.getTransport()
    transport.stop()
    if (repeatId !== null) transport.clear(repeatId)
    repeatId = null
    for (const player of players) {
      // 止めたときの片付けはここでするので、鳴り終わりの片付けは外す
      player.onstop = () => {}
      player.stop()
      player.dispose()
    }
    players.clear()
    playing.value = false
    currentStep.value = -1
  }

  // その行が属する Track（行の入っているパターンの Track）
  function trackOfRow(row: RowState) {
    const beat = getBeat()
    const pattern = beat.patterns.find((item) => item.rows.includes(row))
    return findTrack(beat, pattern?.trackId ?? null)
  }

  // 1つの音を試しに鳴らす（マスを点けたときや、高さを変えたとき）。ミュート・ソロにかかわらず鳴らす
  async function audition(row: RowState, step: BeatStep) {
    const buffers = await prepare()
    voiceFor(row, buffers, auditionGain(trackOfRow(row), row)).play(step, Tone.now())
  }

  // パッドを叩いた音を、待たせずにすぐ鳴らす（Tone.now() は先読みのぶん遅れるので使わない）。
  // 再生中なら、叩いた瞬間にいちばん近いマスの番号を返す。止まっていれば -1
  // ミュート・ソロにかかわらず鳴らす（叩いたのに鳴らないと分かりにくいため）
  async function hit(row: RowState, step: BeatStep): Promise<number> {
    const buffers = await prepare()
    const time = Tone.immediate()
    voiceFor(row, buffers, auditionGain(trackOfRow(row), row)).play(step, time)
    if (!playing.value) return -1
    return stepAt(time)
  }

  function setBpm(bpm: number) {
    Tone.getTransport().bpm.value = bpm
  }

  // 消した行の部品を片付ける
  function prune(keys: Set<string>) {
    for (const [key, voice] of voices) {
      if (!keys.has(key)) {
        voice.dispose()
        voices.delete(key)
      }
    }
  }

  function dispose() {
    stop()
    prune(new Set())
  }

  // ビートの scope（アレンジ全体か、1つのパターン）を、繰り返して length の長さだけ鳴らした音を、
  // 画面の外（Tone.Offline）で作って WAV にする
  async function render(beat: BeatState, scope: PlayScope, length: ExportLength): Promise<ArrayBuffer> {
    const buffers = await prepare()
    const clipAudio = await loadClipAudio(beat)
    const step = stepSeconds(beat.bpm)
    const total = scopeSteps(beat, scope)
    const seconds = exportSeconds(length, total * step)
    const rendered = await Tone.Offline(
      () => {
        const output = createOutput()
        // 行ごとに部品を1つ作る（同じ行は、どこで鳴らしても同じ大きさ）。ミュートの Track・ソロでない Track の行は入っていない
        const rowVoices = new Map<RowState, Voice>()
        for (let i = 0; i * step < seconds; i += 1) {
          for (const hit of hitsAt(beat, scope, i % total)) {
            let voice = rowVoices.get(hit.row)
            if (!voice) {
              voice = createVoice(hit.row.instrument, buffers, output)
              setVolume(voice, hit.gain)
              rowVoices.set(hit.row, voice)
            }
            voice.play(hit.note, i * step)
          }
          for (const start of audioStartsAt(beat, scope, i % total, false)) {
            // 書き出しの終わりより先は鳴らさない
            startAudio({ ...start, seconds: Math.min(start.seconds, seconds - i * step) }, clipAudio, output, i * step)
          }
        }
      },
      seconds,
      EXPORT_CHANNELS,
      EXPORT_SAMPLE_RATE,
    )
    const audio = rendered.get()
    if (!audio) throw new Error('音を作れませんでした')
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i).slice())
    fadeOut(channels, audio.sampleRate, EXPORT_FADE_SECONDS)
    return encodeWav(channels, audio.sampleRate)
  }

  return { playing, currentStep, loading, play, stop, audition, hit, setBpm, prune, dispose, render }
}
