import { ref } from 'vue'
import { sortFiles, unusableMessage } from '../modules/fileDrop.ts'
import { addToLibrary } from './useAssetLibrary.ts'
import { useLocale } from './useLocale.ts'
import { uploadAsset } from './useMovieEditor.ts'

// ファイルを、作品には足さずに、素材として保存する。待つ間にほかの画面へ移っても続けるので、関数の外に1つだけ持つ

// 保存している途中なら、何個中の何個目か
const uploading = ref<{ current: number; total: number } | null>(null)
const uploadError = ref('')

const { t } = useLocale()
// 続けて落とされたら、前の分を終えてから始める
let queue: Promise<void> = Promise.resolve()

async function save(files: File[]) {
  const { usable, unusable } = sortFiles(files)
  const problems = new Set(unusable.length > 0 ? [t(unusableMessage(unusable))] : [])
  uploadError.value = ''
  try {
    for (const [index, file] of usable.entries()) {
      uploading.value = { current: index + 1, total: usable.length }
      const result = await uploadAsset(file)
      if ('asset' in result) addToLibrary(result.asset)
      else problems.add(result.problem)
    }
  } finally {
    uploading.value = null
    uploadError.value = [...problems].join('\n')
  }
}

function saveFiles(files: File[]) {
  queue = queue.then(() => save(files))
}

export function useAssetUpload() {
  return { uploading, uploadError, saveFiles }
}
