"use strict";
// Cursor custom tools cross a protobuf JSON boundary; undefined/functions are not JSON values.
// Keep ordinary JSON, MCP image results and errors intact without leaking raw serialization failures.
function normalizeToolResult(result){
  const encoded=JSON.stringify(result);
  if(typeof encoded!=="string")throw Error("Computer tool did not return a JSON-compatible result.");
  if(Buffer.byteLength(encoded,"utf8")>4000000)throw Error("Computer tool result exceeded the response limit.");
  return JSON.parse(encoded);
}
module.exports={normalizeToolResult};
