import sys,json,base64,zipfile,io,xml.etree.ElementTree as ET,subprocess,shutil,tempfile
b=json.load(sys.stdin);name=b.get('name','');ext=name.rsplit('.',1)[-1].lower()
try:
 raw=base64.b64decode(b['data'],validate=True)
 if len(raw)>8*1024*1024:raise ValueError('单个文件最多 8MB')
 if ext in ['txt','md','json']:
  try:text=raw.decode('utf-8-sig')
  except UnicodeDecodeError:text=raw.decode('gb18030')
  if ext=='json':
   obj=json.loads(text)
   if isinstance(obj,dict) and 'entries' in obj:
    entries=obj['entries'];entries=list(entries.values()) if isinstance(entries,dict) else entries
    text='\n\n'.join((str(e.get('comment') or e.get('name') or '条目')+'\n'+str(e.get('content',''))) for e in entries if isinstance(e,dict) and not e.get('disable',False))
   elif isinstance(obj,dict) and isinstance(obj.get('books'),list):text='\n\n'.join(str(e.get('name',''))+'\n'+str(e.get('content','')) for e in obj['books'] if isinstance(e,dict))
   elif isinstance(obj,dict) and isinstance(obj.get('content'),str):text=obj['content']
   elif isinstance(obj,str):text=obj
   else:raise ValueError('JSON 请使用包含 entries 的世界书或包含 content 的格式')
 elif ext=='docx':
  with zipfile.ZipFile(io.BytesIO(raw)) as z:
   info=z.getinfo('word/document.xml')
   if info.file_size>2*1024*1024:raise ValueError('Word 正文过大')
   root=ET.fromstring(z.read(info));ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
   text='\n'.join(''.join(p.itertext()) if False else ''.join(t.text or '' for t in p.findall('.//w:t',ns)) for p in root.findall('.//w:p',ns))
 elif ext=='pdf':
  if not shutil.which('pdftotext'):raise ValueError('服务器暂不支持 PDF 提取，请另存为 TXT 或 Word')
  with tempfile.TemporaryDirectory() as folder:
   output=__import__('pathlib').Path(folder)/'text.txt'
   def limits():
    import resource
    resource.setrlimit(resource.RLIMIT_AS,(512*1024*1024,512*1024*1024))
    resource.setrlimit(resource.RLIMIT_FSIZE,(2*1024*1024,2*1024*1024))
   r=subprocess.run(['pdftotext','-enc','UTF-8','-',str(output)],input=raw,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=15,preexec_fn=limits if sys.platform!='win32' else None)
   if r.returncode:raise ValueError('PDF 无法读取或正文过大，请检查加密状态或拆分文件')
   if output.stat().st_size>2*1024*1024:raise ValueError('PDF 文字过多，请拆分')
   text=output.read_text(encoding='utf-8')
 else:raise ValueError('支持 TXT、MD、JSON、DOCX、文字型 PDF')
 text=text.strip()
 if not text:raise ValueError('没有读到文字；扫描图片型 PDF 需要先做 OCR')
 if len(text)>350000:raise ValueError('文件文字超过 35 万字，请拆分文件后上传')
 chunks=[]
 while text:
  end=min(15000,len(text))
  if len(text)>15000:
   cut=text.rfind('\n',5000,end)
   if cut>0:end=cut
  chunks.append(text[:end].strip());text=text[end:].strip()
 print(json.dumps({'chunks':chunks},ensure_ascii=False))
except Exception as e:print(json.dumps({'error':str(e) if isinstance(e,ValueError) else '文件格式不正确或读取失败'},ensure_ascii=False))
