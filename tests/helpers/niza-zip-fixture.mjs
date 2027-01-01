import { deflateRawSync } from "node:zlib";

function crc32(bytes) {
  let crc=0xffffffff;
  for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}
export function zip(files) {
  const local=[],central=[];let offset=0;
  for(const [filename,content,compressed] of files) {
    const name=Buffer.from(filename),data=Buffer.from(content),raw=compressed?deflateRawSync(data):data,crc=crc32(data);
    const l=Buffer.alloc(30),c=Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50);l.writeUInt16LE(0x800,6);l.writeUInt16LE(compressed?8:0,8);
    l.writeUInt32LE(crc,14);l.writeUInt32LE(raw.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(name.length,26);
    c.writeUInt32LE(0x02014b50);c.writeUInt16LE(0x800,8);c.writeUInt16LE(compressed?8:0,10);
    c.writeUInt32LE(crc,16);c.writeUInt32LE(raw.length,20);c.writeUInt32LE(data.length,24);
    c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
    local.push(l,name,raw);central.push(c,name);offset+=l.length+name.length+raw.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,directory,end]);
}

export function presentationZip(order,slideText) {
  const main="<p:presentation><p:sldIdLst>"+order.map((n,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+n+'"/>').join("")+"</p:sldIdLst></p:presentation>";
  const rels="<Relationships>"+order.map(n=>'<Relationship Id="rId'+n+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide'+n+'.xml"/>').join("")+"</Relationships>";
  return zip([
    ["ppt/presentation.xml",main,true],
    ["ppt/_rels/presentation.xml.rels",rels,true],
    ...Object.entries(slideText).map(([n,body])=>["ppt/slides/slide"+n+".xml","<a:p><a:t>"+body+"</a:t></a:p>",true])
  ]);
}
