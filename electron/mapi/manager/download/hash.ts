import fs from 'fs'
import crypto from 'crypto'

/** 流式计算文件 sha256，不整文件读进内存 */
export const sha256File = async (filePath: string): Promise<string> => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    for await (const chunk of stream) {
        hash.update(chunk as Buffer)
    }
    return hash.digest('hex')
}

export const fileSize = async (filePath: string): Promise<number> => {
    const stat = await fs.promises.stat(filePath)
    return stat.size
}
