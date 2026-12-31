from pathlib import Path
import shutil, subprocess

config=Path('/etc/nginx/sites-available/my-app')
text=config.read_text()
marker='    location / {\n'
route='''    location /rose-api/ {
        proxy_pass http://127.0.0.1:3101/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 30s;
    }

'''
if route in text:
    print('rose route already installed')
elif text.count(marker)!=1:
    raise SystemExit('Nginx insertion point changed, refusing to edit')
else:
    backup=config.with_name(config.name+'.before-rose')
    if backup.exists():
        raise SystemExit('Prior backup exists, inspect before retrying')
    shutil.copy2(config,backup)
    config.write_text(text.replace(marker,route+marker))
    try:
        subprocess.run(['nginx','-t'],check=True)
    except Exception:
        shutil.copy2(backup,config)
        raise
    subprocess.run(['systemctl','reload','nginx'],check=True)
    print('rose route installed; previous config backed up')
