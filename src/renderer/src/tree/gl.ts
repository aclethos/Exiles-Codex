// Draws the passive tree with the game's own art. Everything is textured quads in tree units, kept
// on the graphics card: moving and zooming only changes the view, so it stays smooth with thousands
// of passives. Layers are drawn in order, each from one image (an atlas, a line sheet, a picture).

const VERT = `#version 300 es
in vec2 p; in vec2 t; in vec4 c; in float s; in vec2 d;
uniform vec4 v; // centre x, centre y, scale x, scale y
uniform vec2 g; // how much d (the way out from the middle) is stretched, and tree units added to it
out vec2 uv; out vec4 tint; out float sat;
void main() { vec2 q = p + d * g.x + sign(d) * g.y; gl_Position = vec4((q.x - v.x) * v.z, (v.y - q.y) * v.w, 0.0, 1.0); uv = t; tint = c; sat = s; }`
const FRAG = `#version 300 es
precision mediump float;
in vec2 uv; in vec4 tint; in float sat;
uniform sampler2D tex;
out vec4 o;
void main() {
  vec4 c = texture(tex, uv);
  float l = dot(c.rgb, vec3(0.3, 0.59, 0.11));
  o = vec4(mix(vec3(l), c.rgb, sat) * tint.rgb * tint.a, c.a * tint.a);
}`

const FLOATS = 11
export type Tint = [number, number, number, number]
export const WHITE: Tint = [1, 1, 1, 1]

/** Collects quads for one image. Coordinates are tree units; image coordinates are pixels.
 *  `grow`: lines get wider and search rings bigger as the view zooms out (see draw). */
export class Quads {
  data: number[] = []
  constructor(
    readonly image: string,
    readonly iw: number,
    readonly ih: number,
    readonly grow?: 'line' | 'ring'
  ) {}
  /** Four corners in order round the shape, each [x, y, image x, image y, and the part of x and y that grows]. */
  shape(q: number[][], tint: Tint = WHITE, sat = 1): void {
    for (const i of [0, 1, 2, 0, 2, 3]) this.data.push(q[i][0], q[i][1], q[i][2] / this.iw, q[i][3] / this.ih, tint[0], tint[1], tint[2], tint[3], sat, q[i][4] ?? 0, q[i][5] ?? 0)
  }
  rect(x: number, y: number, hw: number, hh: number, [ix, iy, w, h]: number[], tint?: Tint, sat?: number, angle = 0): void {
    const [cs, sn] = [Math.cos(angle), Math.sin(angle)]
    const at = (dx: number, dy: number, u: number, v: number): [number, number, number, number] => [x + dx * cs - dy * sn, y + dx * sn + dy * cs, u, v]
    this.shape([at(-hw, -hh, ix, iy), at(hw, -hh, ix + w, iy), at(hw, hh, ix + w, iy + h), at(-hw, hh, ix, iy + h)], tint, sat)
  }
}

export class TreeGl {
  private gl: WebGL2RenderingContext
  private prog: WebGLProgram
  private textures = new Map<string, WebGLTexture>()
  private asked = new Set<string>()
  private layers: { image: string; vao: WebGLVertexArrayObject; buf: WebGLBuffer; count: number; grow?: 'line' | 'ring' }[] = []
  private dead = false

  constructor(
    private canvas: HTMLCanvasElement,
    private onReady: () => void,
    private onError: (text: string) => void
  ) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true })
    if (!gl) throw new Error('This computer cannot draw the tree (WebGL is off).')
    this.gl = gl
    const shader = (type: number, src: string): WebGLShader => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    this.prog = gl.createProgram()!
    gl.attachShader(this.prog, shader(gl.VERTEX_SHADER, VERT))
    gl.attachShader(this.prog, shader(gl.FRAGMENT_SHADER, FRAG))
    ;['p', 't', 'c', 's', 'd'].forEach((n, i) => gl.bindAttribLocation(this.prog, i, n))
    gl.linkProgram(this.prog)
    if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('The tree could not be drawn: ' + gl.getProgramInfoLog(this.prog))
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  /** Loads an image once; `repeat` lets it run on sideways (the lines). */
  image(name: string, url: string, repeat = false): void {
    if (this.asked.has(name)) return
    this.asked.add(name)
    fetch(url)
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b, { premultiplyAlpha: 'premultiply' }))
      .then((bmp) => {
        const gl = this.gl
        if (this.dead) return bmp.close()
        const t = gl.createTexture()!
        gl.bindTexture(gl.TEXTURE_2D, t)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        const ext = gl.getExtension('EXT_texture_filter_anisotropic')
        if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4)
        bmp.close()
        this.textures.set(name, t)
        this.onReady()
      })
      .catch((e) => {
        this.asked.delete(name)
        this.onError(`A tree picture could not be read (${name}): ${(e as Error).message}`)
      })
  }

  /** Forget pictures no longer drawn (the art of a class you switched away from). */
  keep(names: Set<string>): void {
    for (const [n, t] of this.textures)
      if (!names.has(n)) {
        this.gl.deleteTexture(t)
        this.textures.delete(n)
        this.asked.delete(n)
      }
  }

  scene(layers: Quads[]): void {
    const gl = this.gl
    for (const l of this.layers) {
      gl.deleteVertexArray(l.vao)
      gl.deleteBuffer(l.buf)
    }
    this.layers = layers
      .filter((q) => q.data.length)
      .map((q) => {
        const vao = gl.createVertexArray()!
        const buf = gl.createBuffer()!
        gl.bindVertexArray(vao)
        gl.bindBuffer(gl.ARRAY_BUFFER, buf)
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(q.data), gl.STATIC_DRAW)
        ;[2, 2, 4, 1, 2].reduce((at, n, i) => {
          gl.enableVertexAttribArray(i)
          gl.vertexAttribPointer(i, n, gl.FLOAT, false, FLOATS * 4, at * 4)
          return at + n
        }, 0)
        return { image: q.image, vao, buf, count: q.data.length / FLOATS, grow: q.grow }
      })
    gl.bindVertexArray(null)
  }

  draw(view: { cx: number; cy: number; s: number }, w: number, h: number): void {
    const gl = this.gl
    const k = devicePixelRatio || 1
    const [pw, ph] = [Math.round(w * k), Math.round(h * k)]
    if (this.canvas.width !== pw || this.canvas.height !== ph) [this.canvas.width, this.canvas.height] = [pw, ph]
    gl.viewport(0, 0, pw, ph)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(this.prog)
    gl.uniform4f(gl.getUniformLocation(this.prog, 'v'), view.cx, view.cy, 2 / (w * view.s), 2 / (h * view.s))
    // allocated lines and search rings still show on the whole tree; both change gradually with the zoom
    const far = Math.min(1, Math.max(0, (view.s - 3.5) / 8))
    const wide = 1 + 1.4 * far * far * (3 - 2 * far)
    const g = gl.getUniformLocation(this.prog, 'g')
    for (const l of this.layers) {
      const t = this.textures.get(l.image)
      if (!t) continue
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.uniform2f(g, l.grow === 'line' ? wide : 1, l.grow === 'ring' ? Math.min(200, Math.max(0, (view.s - 3.5) * 22)) : 0)
      gl.bindVertexArray(l.vao)
      gl.drawArrays(gl.TRIANGLES, 0, l.count)
    }
    gl.bindVertexArray(null)
  }

  /** Frees the card's memory. The canvas goes with its window, or with the editor. */
  dispose(): void {
    this.dead = true
    this.scene([])
    this.keep(new Set())
    this.gl.deleteProgram(this.prog)
  }
}
