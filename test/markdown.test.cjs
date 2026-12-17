const test=require("node:test"),assert=require("node:assert/strict"),md=require("../media/markdown.js");
test("parses compact paragraph and fenced code without spare blank blocks",()=>assert.deepEqual(md.parse("Intro\n\n```ts\nconst a=1;\n```\n\nDone"),[{type:"paragraph",text:"Intro"},{type:"code",lang:"ts",text:"const a=1;"},{type:"paragraph",text:"Done"}]));
test("markdown inline tokens remain raw text, no executable HTML",()=>assert.deepEqual(md.inline("**yes** `a` <script>x</script>"),[{type:"strong",text:"yes"},{type:"text",text:" "},{type:"code",text:"a"},{type:"text",text:" <script>x</script>"}]));
test("streaming partial fences and list rendering",()=>{assert.equal(md.parse("```js\npartial")[0].text,"partial");assert.deepEqual(md.parse("- a\n- b")[0].items,["a","b"]);});
