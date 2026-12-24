/**
 * MathJax 和它的字体约 2.3 MB，只有文章里真有公式时才初始化。
 * esbuild 把 require() 打成延迟执行的模块，仍在同一个 main.js 里，不联网、不读文件。
 */
export function renderMathSvg(tex: string, display: boolean): string {
  const engine = require('./math-engine') as typeof import('./math-engine');
  return engine.renderMathSvg(tex, display);
}
