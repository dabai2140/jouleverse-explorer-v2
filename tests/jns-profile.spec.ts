import { describe, expect, it } from 'vitest'
import { buildJnsProfile, didPathOf } from '../src/utils/jns-profile'

/**
 * 地址页顶部身份条（v1 `addressInfo.html:3-12` + `getAddressNS()` 对等）。
 *
 * v1 的链路是：`_whois(address)` → tokenId → `tokenURI(tokenId)` → `parseTokenURI()`，
 * 然后把 `description` 当地名显示、`image` 当头像、链到 `/#/did/:name`。
 * 这条用例钉的是「metadata → 身份条」这段纯映射（RPC 部分在视图层）。
 *
 * 链上实测（2026-12-15）：`love.j` 的 tokenURI 解出
 * `{ name: 'JNS #3', description: 'love.j', image: 'data:image/svg+xml;base64,…' }`
 * —— 所以「`description` 才是域名」不是猜的。
 */

const b64 = (obj: unknown) => `data:application/json;base64,${Buffer.from(JSON.stringify(obj), 'utf8').toString('base64')}`

const SVG = 'data:image/svg+xml;base64,PHN2Zy8+'

describe('buildJnsProfile — metadata 映射', () => {
  it('description 是域名，name 是编号（v1 显示 description）', () => {
    const p = buildJnsProfile(b64({ name: 'JNS #3', description: 'love.j', image: SVG }))
    expect(p).not.toBeNull()
    expect(p!.display).toBe('love.j')
    expect(p!.tokenName).toBe('JNS #3')
    expect(p!.image).toBe(SVG)
  })

  it('display 就是 `.j` 域名时给出 DID 路径', () => {
    const p = buildJnsProfile(b64({ name: 'JNS #3', description: 'love.j', image: SVG }))!
    expect(p.didPath).toBe('/did/love.j')
  })

  it('description 缺失 → 退回 name，但不给 DID 链接（name 不是 .j，拼出来是死链）', () => {
    const p = buildJnsProfile(b64({ name: 'JNS #3', image: SVG }))!
    expect(p.display).toBe('JNS #3')
    expect(p.didPath).toBeNull()
  })

  it('外链图一律拦掉（data:image 才放行），但身份条本身照常渲染', () => {
    const p = buildJnsProfile(b64({ name: 'JNS #3', description: 'love.j', image: 'https://evil.example/x.png' }))!
    expect(p.image).toBeNull()
    expect(p.display).toBe('love.j')
  })

  it('两个字段都空 → null（不渲染半截身份条）', () => {
    expect(buildJnsProfile(b64({ image: SVG }))).toBeNull()
  })

  it('tokenURI 不是 base64 JSON / JSON 坏掉 → null，不抛', () => {
    expect(buildJnsProfile('data:application/json;base64,!!!')).toBeNull()
    expect(buildJnsProfile('https://example.com/3.json')).toBeNull()
    expect(buildJnsProfile('')).toBeNull()
    expect(buildJnsProfile(null)).toBeNull()
  })
})

describe('didPathOf — 只认 `.j` 结尾', () => {
  it('正常域名拼 /did/', () => {
    expect(didPathOf('love.j')).toBe('/did/love.j')
  })

  it('不是 .j 结尾 → null（宁可不给入口，不给死链）', () => {
    expect(didPathOf('JNS #3')).toBeNull()
    expect(didPathOf('love')).toBeNull()
    expect(didPathOf('')).toBeNull()
  })
})
