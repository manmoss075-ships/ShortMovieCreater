// YouTube の埋め込みプレーヤー（IFrame Player API）のうち、この画面で使う部分の型。
// https://developers.google.com/youtube/iframe_api_reference

export type YoutubePlayer = {
  seekTo(seconds: number, allowSeekAhead: boolean): void
  playVideo(): void
  pauseVideo(): void
  getCurrentTime(): number
  destroy(): void
}

export type YoutubePlayerOptions = {
  videoId: string
  width?: string | number
  height?: string | number
  // https://developers.google.com/youtube/player_parameters
  playerVars?: Record<string, string | number>
  events?: {
    onReady?: () => void
  }
}

export type YoutubeApi = {
  Player: new (element: HTMLElement, options: YoutubePlayerOptions) => YoutubePlayer
}

declare global {
  interface Window {
    YT?: YoutubeApi
    // API のスクリプトが読み込み終わると呼ばれる
    onYouTubeIframeAPIReady?: () => void
  }
}
