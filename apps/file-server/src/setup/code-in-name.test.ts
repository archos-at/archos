import { expect, test } from 'vitest'
import { codeInName } from './code-in-name.ts'

test.each([
  ['C:\\Users\\Eva\\Downloads\\PRODUCT-Server-7K3QD-M9XTB-4RWHZ-P2VCE.exe', '7K3QD-M9XTB-4RWHZ-P2VCE'],
  ['C:\\Users\\Eva\\Downloads\\PRODUCT-Server-7K3QD-M9XTB-4RWHZ-P2VCE (1).exe', '7K3QD-M9XTB-4RWHZ-P2VCE'],
  ['/Users/eva/Downloads/product-server-7k3qd-m9xtb-4rwhz-p2vce.exe', '7K3QD-M9XTB-4RWHZ-P2VCE'],
  ['/home/eva/7K3QD-M9XTB-4RWHZ-P2VCE/file-server', undefined],
  ['/usr/local/bin/file-server', undefined],
  ['PRODUCT-Server-7K3QD-M9XTB-4RWHZ.exe', undefined],
  ['PRODUCT-Server-7K3QD-M9XTB-4RWHZ-P2VCEX.exe', undefined],
  ['PRODUCT-Server-7K3QD-M9XTB-4RWHZ-P2VCU.exe', undefined],
])('%s', (program, code) => expect(codeInName(program)).toBe(code))
