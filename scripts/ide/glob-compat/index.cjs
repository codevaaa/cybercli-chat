'use strict';
// The pinned ASAR crawler uses promisify(glob.glob). Temp's rimraf uses the
// callback export plus sync() and hasMagic(). Keep their call shapes while
// using a current glob implementation solely in the IDE release toolchain.
const { callbackify, promisify } = require('node:util');
const { glob, globSync, hasMagic } = require('glob-modern');
const legacy = callbackify(glob);
legacy[promisify.custom] = glob;
module.exports = Object.assign(legacy, { glob: legacy, sync: globSync, hasMagic });
