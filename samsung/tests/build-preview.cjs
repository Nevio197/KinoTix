'use strict'
const esbuild=require('esbuild')
const fs=require('node:fs')
const path=require('node:path')
const here=path.resolve(__dirname,'..')
const source=path.join(__dirname,'node_modules/mp4box')
const {version}=require(path.join(source,'package.json'))
esbuild.buildSync({
  stdin:{contents:"export {createFile} from 'mp4box'",resolveDir:__dirname},
  outfile:path.join(here,'widget/mp4box.js'),bundle:true,format:'iife',
  globalName:'KinoMP4',target:'chrome115',platform:'browser',minify:true,legalComments:'none',
  banner:{js:'/* MP4Box.js '+version+' · BSD-3-Clause · https://github.com/gpac/mp4box.js · licenses/mp4box.txt */'}
})
fs.copyFileSync(path.join(source,'LICENSE'),path.join(here,'licenses/mp4box.txt'))
