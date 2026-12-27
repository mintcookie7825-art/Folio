import { Resvg } from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'
import { readFileSync, writeFileSync } from 'node:fs'
const png = new Resvg(readFileSync('public/folio.svg'), { fitTo: { mode: 'width', value: 256 } })
  .render()
  .asPng()
writeFileSync('public/folio.png', png)
writeFileSync('public/folio.ico', await pngToIco(png))
