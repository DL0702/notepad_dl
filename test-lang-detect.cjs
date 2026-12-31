// 按内容识别语言的测试：正例（必须认对，且认出的语言能被美化器接受）、反例（必须认不出，返回 null）
const assert = require('assert')

const SQL = `select * from (select * from (
with avg_inv as (
    select
        matr_id,
        round(sum(sku_qty) * 1.0 / count(distinct back_date), 2) as avg_daily_inventory
    from wm_stock_history
    where DATE_FORMAT(back_date, '%Y%m') = DATE_FORMAT(CURDATE(), '%Y%m')
    group by matr_id
),
avg_sale as (
    select matr_id, round(sum(sku_qty) * 1.0 / count(distinct bus_date), 2) as avg_daily_sales
    from finance_bill bu inner join finance_bill_item bub on bu.id=bub.bill_id
    where DATE_FORMAT(bus_date, '%Y%m') = DATE_FORMAT(CURDATE(), '%Y%m')
    group by matr_id
)
select p.id, coalesce(i.avg_daily_inventory, 0) as avg_daily_inventory,
       case when coalesce(s.avg_daily_sales, 0) = 0 then null
            else round(i.avg_daily_inventory / s.avg_daily_sales, 2)
       end as turnover_days #周转天数
from base_matr p
left join avg_inv i on p.id = i.matr_id
left join avg_sale s on p.id = s.matr_id
) t
) t2`

const POSITIVE = {
  sql: [SQL,
    'CREATE TABLE IF NOT EXISTS `sys_user` (\n  `id` bigint NOT NULL AUTO_INCREMENT COMMENT \'主键\',\n  `user_name` varchar(50) NOT NULL COMMENT \'账号\',\n  PRIMARY KEY (`id`),\n  KEY `idx_user_name` (`user_name`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT=\'用户\';',
    '-- 今日销售\n/* 含退货 */\nSELECT a.id, #{item.name}, ${ew.customSqlSegment}\nFROM t_order a\nWHERE a.create_time >= CURDATE() AND a.status IN (1, 2)\nORDER BY a.id DESC LIMIT 100;',
    'insert into t_log (a, b, c) values (1, 2, 3), (4, 5, 6);\nupdate t_log set b = b + 1 where a = 1;\n',
    '-- 查询每日库存\nSELECT\n    matr_id AS `物料编码`,\n    round(sum(sku_qty) / count(distinct back_date), 2) AS 均量\nFROM wm_stock_history\nWHERE back_date >= CURDATE()\nGROUP BY matr_id\nORDER BY matr_id;\n'
  ],
  json: ['{"a":1,"b":[1,2,3],"c":{"d":null,"e":true}}', '[\n  1,\n  2\n]', '/* config */\n{\n  // 注释\n  "name": "x",\n  "list": [1, 2,],\n}'],
  xml: ['<?xml version="1.0" encoding="UTF-8"?>\n<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><dependencies><dependency><groupId>a</groupId><artifactId>b</artifactId></dependency></dependencies></project>',
    '<mapper namespace="com.x.UserMapper">\n    <select id="list" resultType="User">\n        select * from t_user\n        <where>\n            <if test="name != null">and name like concat(\'%\', #{name}, \'%\')</if>\n        </where>\n    </select>\n</mapper>'],
  html: ['<!DOCTYPE html>\n<html lang="zh">\n<head><meta charset="utf-8"><title>t</title></head>\n<body>\n<div class="a">\n<br>\n<p>hi & bye</p>\n<img src="a.png">\n</div>\n</body>\n</html>', '<div>\n  <span>x</span>\n</div>'],
  vue: ['<template>\n  <div class="app">\n    <el-button @click="onClick">{{ msg }}</el-button>\n  </div>\n</template>\n\n<script setup lang="ts">\nimport { ref } from "vue"\nconst msg = ref<string>("hi")\nfunction onClick() { msg.value = "clicked" }\n</script>\n\n<style scoped lang="scss">\n.app { .x { color: red; } }\n</style>\n',
    '<script>\nexport default {\n  data() { return { a: 1 }\n  }\n}\n</script>\n<template>\n  <p>{{ a }}</p>\n</template>\n'],
  css: ['body {\n  margin: 0;\n  font-family: "Helvetica Neue", Arial, sans-serif;\n}\n\n.a > .b:hover, .c {\n  color: #333 !important;\n  background: url(data:image/png;base64,iVBORw0KGgo=) no-repeat;\n}\n@media (max-width: 768px) {\n  .a { display: none; }\n}\n@import url("x.css");\n',
    ':root {\n  --main-color: #06c;\n}\n.a {\n  color: var(--main-color);\n  &--mod { color: red; }\n}\n'],
  scss: ['$primary: #333;\n@mixin box($pad: 4px) {\n  padding: $pad;\n}\n.a {\n  color: $primary;\n  @include box(8px);\n  .b { margin: 0; }\n  @if $x { color: red; } @else if $y { color: blue; } @else { color: green; }\n}\n@use "other";\n'],
  less: ['@base: #f938ab;\n.mixin(@radius) when (@radius > 0) {\n  border-radius: @radius;\n}\n.a {\n  color: @base;\n  .mixin(4px);\n  &:extend(.b);\n}\n'],
  yaml: ['server:\n  port: 8080\nspring:\n  datasource:\n    url: jdbc:mysql://localhost:3306/db?useSSL=false\n    username: root\n    password: secret\nmy:\n  list:\n    - a\n    - b\n  script:\n    - |\n      echo hello\n      echo world\n'],
  markdown: ['# 标题\n\n第一段 **加粗** 文字。\n\n## 小节\n\n- 项目一\n- 项目二\n\n[链接](https://example.com) 与 `代码`。\n\n```js\nconst a = 1\n```\n',
    '---\ntitle: x\n---\n# 标题\n\n正文。\n'],
  javascript: ['import { a } from "./a.js"\nexport default function run(x) {\n  const y = x ?? 0\n  if (y > 1) { console.log(`v=${y}`) }\n  return y * 2\n}\n',
    'const { defineConfig } = require("./c")\nmodule.exports = defineConfig({ a: 1 })\n',
    'import React from "react"\nexport default function App() {\n  return <div className="app"><span>hi</span></div>\n}\n'],
  typescript: ['import type { Item } from "./types"\ninterface Repo {\n  find(id: string): Promise<Item | null>\n}\nexport const repo: Repo = {\n  async find(id) { return null }\n}\n'],
  tsx: ['import type { FC } from "react"\ninterface Props { name: string }\nexport const App: FC<Props> = ({ name }) => {\n  return <p>{name}</p>\n}\n']
}

const NEGATIVE = {
  '空文本': ['', '   \r\n\t'],
  '含 NUL 的二进制': ['select\x00 from'],
  '普通中文笔记': ['今天要做的事情：\n1. 写周报\n2. 回复邮件（张三、李四）\n\n备注：下周一开会，地点在 3 楼会议室。'],
  '含 SQL 词的英文句子': ['Select the option you want and delete the old file from the list where it belongs.',
    'Delete the row from the table where the name is null and insert it again.',
    'Set the value to 10 and show the result. Use the default port.'],
  '讲解 SQL 写法的中文笔记': ['select 语句的写法：先用 select * from 表名 where 条件 筛选出数据，再用 group by 分组、order by 排序，\nleft join 用来关联另一张表，最后用 limit 限制条数。\n'],
  '日志文件': ['2026-12-17 10:00:00.123 INFO  com.x.Service - slow sql: select * from t_order where id = 1\n2026-12-17 10:00:01.000 WARN  com.x.Dao - update t_user set name = ? where id = 2\n'],
  'Java': ['package com.x;\n\nimport java.util.List;\n\npublic class User {\n    private String name;\n    private int age;\n    public String getName() { return name; }\n    public static void main(String[] args) { System.out.println("hi"); }\n}\n'],
  'C#': ['using System;\nusing System.Collections.Generic;\n\nnamespace App\n{\n    public class Program\n    {\n        public static void Main(string[] args)\n        {\n            var names = new List<string> { "a", "b" };\n            names.ForEach(n => Console.WriteLine(n));\n        }\n    }\n}\n'],
  'C': ['#include <stdio.h>\n\nint main(void) {\n    int a = 1;\n    printf("%d\\n", a);\n    return 0;\n}\n'],
  'Go': ['package main\n\nimport "fmt"\n\nfunc main() {\n\tx := []int{1, 2, 3}\n\tfor _, v := range x {\n\t\tif v > 1 {\n\t\t\tfmt.Println(v)\n\t\t}\n\t}\n}\n'],
  'Rust': ['use std::collections::HashMap;\n\nfn main() {\n    let mut m = HashMap::new();\n    m.insert("a", 1);\n    println!("{:?}", m);\n}\n'],
  'Python': ['import os\n\n\ndef main():\n    with open("a.txt") as f:\n        for line in f:\n            print(line.strip())\n\n\nif __name__ == "__main__":\n    main()\n'],
  'Shell': ['#!/bin/bash\nset -e\n# install deps\nnpm install\nfor f in *.txt; do\n  echo "key: $f"\ndone\nawk \'{print $1}\' a.log > b.log\n'],
  'Makefile': ['all: build test\n\nbuild:\n\tnpm run build\n\ntest:\n\tnpm test\n'],
  'properties': ['# app config\nserver.port=8080\napp.name=demo\napp.list=a,b,c\n'],
  'INI': ['[server]\nport = 8080\nhost = 127.0.0.1\n\n[client]\ntimeout = 30\n'],
  'Dockerfile': ['FROM node:20\nWORKDIR /app\nCOPY . .\nRUN npm install\nCMD ["node", "index.js"]\n'],
  'CSV': ['name,age,city\nTom,20,BJ\nJerry,22,SH\n'],
  '邮件正文': ['From: a@b.com\nTo: c@d.com\nSubject: hello\n\nThis is the body of the message.\nThanks.\n'],
  '不像标记的尖括号文字': ['<TODO> fix this later\nsome notes\n'],
  '不是 JSON 也不是别的（花括号片段）': ['{ this is not: valid anything ]', '{ a: 1, b: 2, c: 3 } function\n'],
  'PHP': ['<?php\nfunction f($a) { return $a + 1; }\n'],
  '只有一条声明的配置片段': ['timeout: 30\nretries = 3\n'],
  'TOML': ['[server]\nport = 8080\n\n[database]\nurl = "mysql://localhost/db"\n']
}

async function main() {
  const { detectLangFromText } = await import('file:///G:/notepad_dl/src/editor/langDetect.js')
  const { formatCode, FORMATTABLE } = await import('file:///G:/notepad_dl/src/editor/formatting.js')

  let pos = 0
  for (const [lang, samples] of Object.entries(POSITIVE)) {
    assert.ok(FORMATTABLE.has(lang), `识别器会返回 ${lang}，但它没有美化器`)
    for (const s of samples) {
      const got = detectLangFromText(s)
      assert.strictEqual(got, lang, `应识别为 ${lang}，实际 ${got}：\n${s.slice(0, 80)}`)
      // 前后空白、BOM、CRLF 都不影响
      assert.strictEqual(detectLangFromText('\uFEFF\r\n' + s.replace(/\n/g, '\r\n') + '\r\n  '), lang, `${lang}：BOM/CRLF/空白不应影响识别`)
      // 认出来的语言，美化器必须能接受
      let out = null
      try { out = await formatCode(s, lang) } catch (e) { out = null; assert.fail(`${lang} 美化失败：${e.message}\n${s.slice(0, 80)}`) }
      assert.ok(typeof out === 'string' && out.trim().length > 0, `${lang} 美化结果为空`)
      pos++
    }
  }
  let neg = 0
  for (const [name, samples] of Object.entries(NEGATIVE)) {
    for (const s of samples) {
      const got = detectLangFromText(s)
      assert.strictEqual(got, null, `${name} 不应被识别，实际认成了 ${got}：\n${s.slice(0, 80)}`)
      neg++
    }
  }
  // 特意写成别名的两类：YAML 文件第一行是 # 注释、后面全是键值和列表（看着像 Markdown 的标题 + 列表），必须按 YAML
  assert.strictEqual(detectLangFromText('# 应用配置\nserver:\n  port: 8080\n  list:\n    - a\n    - b\n'), 'yaml')
  // JS 对象里带函数：是 JS 不是 JSON
  assert.strictEqual(detectLangFromText('{\n  "a": 1,\n  run: function () { return 1 }\n}\n'), 'javascript')

  // 美化 JSON 不能把键名上的引号弄丢（否则结果不再是合法 JSON）
  const strict = '{"name":"x","list":[1,2,3],"nested":{"a":true}}'
  const pretty = await formatCode(strict, 'json')
  assert.deepStrictEqual(JSON.parse(pretty), JSON.parse(strict), '美化后的 JSON 应仍是合法 JSON')
  assert.ok(/"name":/.test(pretty), `JSON 的键名应保留引号：${pretty}`)
  const json5 = await formatCode('{ a: 1, "b-c": 2 }', 'json')
  assert.ok(/\ba:/.test(json5) && /"b-c":/.test(json5), `JSON5 里的引号也应原样保留：${json5}`)
  console.log(`==== 按内容识别语言测试全部通过（正例 ${pos}，反例 ${neg}）====`)
}

main().catch(e => { console.error('FAILED:', e && e.stack || e); process.exit(1) })
