import type { Config } from './types'

export type Gif = { url: string; preview: string; about: string }
export type Source = keyof Config['gifs']
export const SOURCES: Record<Source, { name: string; hint: string }> = {
  giphy: { name: 'GIPHY', hint: 'Search GIPHY' },
  klipy: { name: 'KLIPY', hint: 'Search KLIPY' },
}

// A GIF is sent as a message with only its address. We load no other addresses: they could belong to anybody,
// who would learn the address of everyone who reads the message.
const TAG = 'gif:'
const ALLOWED = /^https:\/\/((media\d*|i)\.giphy\.com|static\d*\.klipy\.com)\//
export const gifMessage = (gif: Gif) => TAG + gif.url
export const gifIn = (text: string) => (text.startsWith(TAG) && ALLOWED.test(text.slice(TAG.length)) ? text.slice(TAG.length) : undefined)

type Giphy = { data: { title: string; images: Record<'fixed_height' | 'fixed_width_small', { url: string }> }[] }
type Klipy = { data: { data: { title: string; type?: string; file?: Record<string, Record<string, { url: string }>> }[] } }

async function get<T>(url: string, query: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${url}?${new URLSearchParams(query)}`, { signal })
  if (response.status === 429) throw new Error('Too many GIF searches for now. Try again later.')
  if (!response.ok) throw new Error('The GIF service refused. Its key may be wrong.')
  return response.json()
}

/** Without words, what is popular. */
export async function findGifs(source: Source, key: string, words: string, signal: AbortSignal): Promise<Gif[]> {
  const q = words.trim().slice(0, 50)
  if (source === 'giphy') {
    const { data } = await get<Giphy>(`https://api.giphy.com/v1/gifs/${q ? 'search' : 'trending'}`, { api_key: key, limit: '24', rating: 'pg-13', ...(q && { q }) }, signal)
    return data.map((g) => ({ url: g.images.fixed_height.url, preview: g.images.fixed_width_small.url, about: g.title }))
  }
  const { data } = await get<Klipy>(`https://api.klipy.com/api/v1/${encodeURIComponent(key)}/gifs/${q ? 'search' : 'trending'}`, { per_page: '24', content_filter: 'medium', ...(q && { q }) }, signal)
  return data.data.flatMap(({ title, file }) => {
    const url = (file?.md ?? file?.sm ?? file?.hd)?.gif?.url
    return url ? [{ url, preview: (file?.sm ?? file?.xs)?.gif?.url ?? url, about: title }] : []
  })
}
