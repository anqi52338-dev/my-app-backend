# 世界书文件、朋友圈与设置分类

世界书支持 TXT/MD/JSON（entries 世界书或 books/content 格式）/DOCX/文字型 PDF。每文件8MB，每批最多5个，长文按15000字以内拆书；总库原有50本/40万字限制不变。导入不自动启用、不执行文件内容。后台采用revision冲突检查，Word仅解压document.xml且限制大小，PDF使用poppler-utils的pdftotext（Linux资源/文件大小/超时限制），扫描PDF无文字会提示OCR，不猜内容。服务器需 apt install poppler-utils。

circle.js创建moment_comments，旧moments.comment保留。评论提交requestId幂等，先保存后生成，回复关联reply_to，唯一索引防重复。失败保留评论且可重试，最多3次；重启后pending标记failed，不自动重放生成。删除帖子同时清理评论。评论及回复纳入/api/export和原SQLite备份。

主动朋友圈默认开启，可独立关闭，启动后约30分钟首次考虑；至少3小时间隔，上海时区每天最多5次尝试，失败也计数；跨日期完成的生成不发布以保全天限额。空闲/未拉黑时执行，不补发，不保证发满；在小手机的双人朋友圈内发布，不发到抖音。使用当前线路额度，环境不提供天气，不额外查天气。生成失败、关闭开关时不落帖。

settings-circle.css/circle.js把现有设置卡片移动到五个原生details分类，原控件ID和保存逻辑保留。抖音/世界书独立快捷入口单列间距，分组防flex压缩。朋友圈刷新保留未提交输入、光标；点赞/旧评论端点也返回完整新评论列表。

验证：test-circle.cjs覆盖每日五次上限、延迟初始化、评论幂等和回复关联、保留旧评论；Chrome手机实际HTTP测试覆盖五分类/快捷入口间距/导入TXT JSON DOCX/无自动启用/评论与回复刷新持久化；Linux隔离stage验证PDF导入。测试模型本地模拟，不实发测试朋友圈，不消耗用户模型余额。
