// detectEncoding 编码检测无头测试：直接测试 file-read.cjs 里的真实函数
const iconv = require('iconv-lite')
const { detectEncoding } = require('G:/notepad_dl/electron/file-read.cjs')

// 1) 纯 UTF-8 中文（含全角冒号等高频字符）
const utf8Text = '#按季度统计 SELECT …：科室不可收费耗材按照科室和消耗数据生成自动请领计划；\n'.repeat(20)
if (detectEncoding(Buffer.from(utf8Text, 'utf8')) !== 'utf8') throw new Error('纯 UTF-8 判错')

// 2) 纯 GBK 中文（Notepad++ 时代常见）：库房问题：拣货功能需要自动分配库存拣货
const gbkText = '库房问题：\n1.拣货功能需要自动分配库存拣货：需要增加科室需求（先期初、然后近效期、先进先出自动分配）；\n'.repeat(20)
if (detectEncoding(iconv.encode(gbkText, 'gbk')) !== 'gbk') throw new Error('纯 GBK 判错')

// 3) 用户场景：UTF-8 日志 + 开头混入少量非法字节（源头已损坏）——旧逻辑一票否决判 GBK 导致乱码
const good = '2026-10-12 INFO ZoeServiceImpl - 正在同步科室：北京天坛医院神经内科\n<deptName>北京天坛医院</deptName>\n'
const buf = Buffer.concat([Buffer.from([0x00, 0xB1, 0xF9, 0x81]), Buffer.from(good.repeat(50), 'utf8')])
if (detectEncoding(buf) !== 'utf8') throw new Error('混合编码判错（应为 utf8）')

// 4) 纯 ASCII
if (detectEncoding(Buffer.from('SELECT id FROM finance_bill\r\n'.repeat(10), 'ascii')) !== 'utf8') throw new Error('ASCII 判错')

// 5) BOM 优先
if (detectEncoding(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('中文', 'utf8')])) !== 'utf8-bom') throw new Error('BOM')

// 6) 真 GBK 长文档（大量中文不触发噪声阈值）
const gbkLong = '医院耗材供应链管理系统：科室申领单、配送出库、采购订单、入库单、消耗登记、调价单、盘点单等业务单据流转。'.repeat(15)
if (detectEncoding(iconv.encode(gbkLong, 'gbk')) !== 'gbk') throw new Error('GBK 长文档判错')

// 7) 512KB 采样恰好切在多字节字符中间：不能因此判成 GBK（行宽 301 字节，样本最后一个字节是「中」的起始字节 E4）
const boundaryBuf = Buffer.from(('x'.repeat(240) + '中'.repeat(20) + '\n').repeat(1800), 'utf8')
if (boundaryBuf[524287] !== 0xe4) throw new Error('测试数据构造有误：样本末尾没有切在多字节字符中间')
if (detectEncoding(boundaryBuf) !== 'utf8') throw new Error('采样切在多字节字符中间时判错（应为 utf8）')

console.log('detectEncoding: ALL PASS')
