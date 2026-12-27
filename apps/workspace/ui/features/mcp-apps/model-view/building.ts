import type { ShapePart } from '@/lib/bim/model-shape-wire'
import { viewMatrix, type Camera } from './camera'

/** Red, green, blue and how solid, each 0 to 255. Nothing is drawn of an element that is not solid at all. */
export type Ink = readonly [number, number, number, number]

export type Cut = { from: number; to: number } | null

export interface Look {
  camera: Camera
  cut: Cut
  /** The colour of what a cut goes through, and of the lines. */
  line: Ink
}

const TEXTURE_WIDTH = 256

const PLACE = `#version 300 es
precision highp float;
layout(location = 0) in vec3 corner;
layout(location = 1) in uint element;
uniform mat4 view;
uniform vec3 low;
uniform vec3 span;
uniform highp sampler2D inks;
flat out vec4 ink;
flat out uint slot;
out vec3 place;
void main() {
  place = low + corner * span;
  slot = element;
  ink = texelFetch(inks, ivec2(int(element) % ${TEXTURE_WIDTH}, int(element) / ${TEXTURE_WIDTH}), 0);
  gl_Position = view * vec4(place, 1.0);
}`

const PAINT = `#version 300 es
precision highp float;
flat in vec4 ink;
flat in uint slot;
in vec3 place;
uniform vec2 cut;
uniform vec4 line;
uniform int pass;
uniform int part;
out vec4 color;
const int SOLID = 0;
const int CLEAR = 1;
const int LINES = 2;
const int PICK = 3;
void main() {
  if (ink.a == 0.0 || place.y < cut.x || place.y > cut.y) discard;
  bool solid = ink.a > 0.98;
  if (pass == PICK) {
    if (ink.a < 0.4) discard;
    color = vec4(float(slot & 255u), float(slot >> 8u), float(part + 1), 255.0) / 255.0;
    return;
  }
  if (pass == LINES) {
    color = vec4(line.rgb, solid ? 0.62 : ink.a * 0.55);
    return;
  }
  if (solid != (pass == SOLID)) discard;
  vec3 facing = normalize(cross(dFdx(place), dFdy(place)));
  if (pass == SOLID && !gl_FrontFacing && cut.y < 1e6) {
    color = vec4(line.rgb, 1.0);
    return;
  }
  float sun = abs(dot(facing, normalize(vec3(0.42, 0.82, 0.39))));
  float side = abs(dot(facing, normalize(vec3(-0.7, 0.1, 0.7))));
  color = vec4(ink.rgb * (0.66 + 0.28 * sun + 0.08 * side), ink.a);
}`

function program(gl: WebGL2RenderingContext): WebGLProgram {
  const made = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, PLACE],
    [gl.FRAGMENT_SHADER, PAINT],
  ] as const) {
    const shader = gl.createShader(type) as WebGLShader
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(made, shader)
  }
  gl.linkProgram(made)
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(`The drawing program did not link: ${gl.getProgramInfoLog(made)}`)
  return made
}

interface Drawn {
  part: ShapePart
  array: WebGLVertexArrayObject
  triangles: WebGLBuffer
  lines: WebGLBuffer
  inks: WebGLTexture
}

export interface Building {
  add(part: ShapePart): void
  paint(inkOf: (element: ShapePart['elements'][number]) => Ink): void
  draw(look: Look): void
  at(x: number, y: number, look: Look): ShapePart['elements'][number] | null
}

const NO_CUT: readonly [number, number] = [-1e9, 1e9]

export function buildingIn(canvas: HTMLCanvasElement): Building | null {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: 'low-power' })
  if (!context) return null
  const gl = context
  const shading = program(gl)
  const uniform = Object.fromEntries(['view', 'low', 'span', 'inks', 'cut', 'line', 'pass', 'part'].map((name) => [name, gl.getUniformLocation(shading, name)]))
  const drawn: Drawn[] = []
  let reach = 1

  const buffer = (target: number, data: ArrayBufferView<ArrayBuffer>): WebGLBuffer => {
    const made = gl.createBuffer()
    gl.bindBuffer(target, made)
    gl.bufferData(target, data, gl.STATIC_DRAW)
    return made
  }

  const pass = (look: Look, kind: 0 | 1 | 2 | 3, width: number, height: number) => {
    gl.uniformMatrix4fv(uniform.view as WebGLUniformLocation, false, viewMatrix(look.camera, width / height, reach))
    const [from, to] = look.cut ? [look.cut.from, look.cut.to] : NO_CUT
    gl.uniform2f(uniform.cut as WebGLUniformLocation, from, to)
    gl.uniform4f(uniform.line as WebGLUniformLocation, look.line[0] / 255, look.line[1] / 255, look.line[2] / 255, 1)
    gl.uniform1i(uniform.pass as WebGLUniformLocation, kind)
    drawn.forEach(({ part, array, triangles, lines, inks }, index) => {
      const [x0, y0, z0, x1, y1, z1] = part.box
      gl.uniform3f(uniform.low as WebGLUniformLocation, x0, y0, z0)
      gl.uniform3f(uniform.span as WebGLUniformLocation, x1 - x0, y1 - y0, z1 - z0)
      gl.uniform1i(uniform.part as WebGLUniformLocation, index)
      gl.bindTexture(gl.TEXTURE_2D, inks)
      gl.bindVertexArray(array)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, kind === 2 ? lines : triangles)
      gl.drawElements(kind === 2 ? gl.LINES : gl.TRIANGLES, kind === 2 ? part.lines.length : part.triangles.length, gl.UNSIGNED_INT, 0)
    })
  }

  const begin = (width: number, height: number) => {
    gl.useProgram(shading)
    gl.viewport(0, 0, width, height)
    gl.clearColor(0, 0, 0, 0)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.disable(gl.BLEND)
  }

  const pickingFrame = gl.createFramebuffer()
  const pickingColour = gl.createRenderbuffer()
  const pickingDepth = gl.createRenderbuffer()
  /** The canvas blends its samples, which would mix two element numbers into a third; this buffer holds one per pixel. */
  const intoPicking = (width: number, height: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickingFrame)
    gl.bindRenderbuffer(gl.RENDERBUFFER, pickingColour)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pickingColour)
    gl.bindRenderbuffer(gl.RENDERBUFFER, pickingDepth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, pickingDepth)
  }

  return {
    add(part) {
      const array = gl.createVertexArray()
      gl.bindVertexArray(array)
      buffer(gl.ARRAY_BUFFER, part.corners as Uint16Array<ArrayBuffer>)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 8, 0)
      gl.enableVertexAttribArray(1)
      gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_SHORT, 8, 6)
      const triangles = buffer(gl.ELEMENT_ARRAY_BUFFER, part.triangles as Uint32Array<ArrayBuffer>)
      const lines = buffer(gl.ELEMENT_ARRAY_BUFFER, part.lines as Uint32Array<ArrayBuffer>)
      gl.bindVertexArray(null)
      const [x0, y0, z0, x1, y1, z1] = part.whole
      reach = Math.max(1, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2)
      drawn.push({ part, array, triangles, lines, inks: gl.createTexture() })
    },
    paint(inkOf) {
      for (const { part, inks } of drawn) {
        const rows = Math.ceil(part.elements.length / TEXTURE_WIDTH)
        const texels = new Uint8Array(TEXTURE_WIDTH * rows * 4)
        part.elements.forEach((element, slot) => texels.set(inkOf(element), slot * 4))
        gl.bindTexture(gl.TEXTURE_2D, inks)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, TEXTURE_WIDTH, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, texels)
      }
    },
    draw(look) {
      const { width, height } = canvas
      if (width === 0 || height === 0) return
      begin(width, height)
      gl.enable(gl.POLYGON_OFFSET_FILL)
      gl.polygonOffset(1, 1)
      pass(look, 0, width, height)
      gl.disable(gl.POLYGON_OFFSET_FILL)
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(false)
      pass(look, 2, width, height)
      pass(look, 1, width, height)
      gl.depthMask(true)
    },
    at(x, y, look) {
      const { width, height } = canvas
      if (width === 0 || height === 0) return null
      const scale = width / Math.max(1, canvas.clientWidth)
      intoPicking(width, height)
      begin(width, height)
      pass(look, 3, width, height)
      const pixel = new Uint8Array(4)
      gl.readPixels(Math.round(x * scale), height - 1 - Math.round(y * scale), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      const [low = 0, high = 0, part = 0] = pixel
      return drawn[part - 1]?.part.elements[low + high * 256] ?? null
    },
  }
}
