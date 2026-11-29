const encoder=new TextEncoder();
const table=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++) n=n&1?(n>>>1)^0xedb88320:n>>>1;
  return n>>>0;
});
function crc32(bytes){let n=0xffffffff;for(const byte of bytes)n=table[(n^byte)&255]^(n>>>8);return (n^0xffffffff)>>>0;}
function block(size){const bytes=new Uint8Array(size);return [bytes,new DataView(bytes.buffer)];}

/** Uncompressed ZIP, UTF-8 names, one in-memory entry at a time. */
export async function zipFiles(files){
  const local=[],directory=[];let offset=0,directorySize=0;
  for(const {name,content} of files){
    const filename=encoder.encode(name);
    const data=typeof content==='string'?encoder.encode(content):new Uint8Array(await content.arrayBuffer());
    const crc=crc32(data);
    const [head,h]=block(30);h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(12,33,true);
    h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,filename.length,true);
    const [entry,e]=block(46);e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);entry.set(head.subarray(4,28),6);e.setUint32(42,offset,true);
    local.push(head,filename,data);directory.push(entry,filename);
    offset+=head.length+filename.length+data.length;directorySize+=entry.length+filename.length;
  }
  const [end,e]=block(22);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,directorySize,true);e.setUint32(16,offset,true);
  return new Blob([...local,...directory,end],{type:'application/zip'});
}
