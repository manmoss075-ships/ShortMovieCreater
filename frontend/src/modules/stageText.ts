// 編集画面のプレビューに重ねる文字の置き方。できあがる動画と同じ大きさの面（1080×1920 など）に px で置き、
// 面ごと縮めて見せる。位置はバックエンドの layout.render_caption・render_heading・render_bottom と同じにする。
// Vue も fetch も使わない

import type { TextStyle } from '../types/api.ts'
import { textCssOf } from './layoutPreview.ts'
import { type CaptionPosition, MOVIE_CANVAS, MOVIE_CAPTION, type MovieOrientation, type TextPlace } from './movie.ts'

type Css = Record<string, string>

// 字幕の行の高さ（文字の大きさの何倍か）。バックエンドの render_caption と同じ
const CAPTION_LINE_SPACING = 1.3

// 折り返す幅と行の高さ。場所を決めていない字幕は place が null
export type TextBox = Pick<TextPlace, 'paddingX' | 'lineSpacing'>

export function captionTextBox(orientation: MovieOrientation): TextBox {
  return { paddingX: MOVIE_CAPTION[orientation].paddingX, lineSpacing: CAPTION_LINE_SPACING }
}

// 文字のかたまりの見た目。幅は中身に合わせ、余白までで折り返す（帯の左右の分は、折り返すときにブラウザーが数える）
export function textBlockCss(style: TextStyle, box: TextBox, orientation: MovieOrientation): Css {
  const canvas = MOVIE_CANVAS[orientation]
  return {
    ...textCssOf(style, box.lineSpacing, box.paddingX, canvas.width),
    width: 'max-content',
    maxWidth: `${canvas.width - box.paddingX * 2}px`,
  }
}

// 面の at 割のところに真ん中を置くようずらす量。面からはみ出すなら、端にそろうまでにする
function insideShift(at: number, size: number): string {
  return `clamp(${-at * size}px, -50%, ${(1 - at) * size}px - 100%)`
}

// 場所を決めた文字のかたまりの位置（真ん中を position に置く）
export function placedCss(position: CaptionPosition, orientation: MovieOrientation): Css {
  const { width, height } = MOVIE_CANVAS[orientation]
  return {
    position: 'absolute',
    left: `${position.x * width}px`,
    top: `${position.y * height}px`,
    transform: `translate(${insideShift(position.x, width)}, ${insideShift(position.y, height)})`,
  }
}

// 場所を決めていない字幕の位置（下寄りの真ん中。行は下からそろえる）
export function captionDefaultCss(orientation: MovieOrientation): Css {
  return { position: 'absolute', left: '50%', bottom: `${MOVIE_CAPTION[orientation].marginBottom}px`, transform: 'translateX(-50%)' }
}

// 場所を決めていない、ずっと出す文字を並べる範囲
export function regionCss(place: TextPlace): Css {
  return {
    top: `${place.top}px`,
    height: `${place.height}px`,
    gap: `${place.gap}px`,
    justifyContent: place.align === 'center' ? 'center' : place.align === 'start' ? 'flex-start' : 'flex-end',
    transform: `translateY(${place.shiftY}px)`,
  }
}
