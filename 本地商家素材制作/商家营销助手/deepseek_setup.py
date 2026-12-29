"""Masked entry. Validate against the selected provider before replacing a working key."""
import threading
import json
import http.client
import re
import queue
import tkinter as tk
from tkinter import ttk
import video_key
import deepseek_text as ds


PENDING=ds.FILE.with_name('deepseek-pending.dpapi')


def models(key):
    conn=http.client.HTTPSConnection(ds.HOST,timeout=10)
    try:
        conn.request('GET','/v1/models',headers={'Authorization':'Bearer '+key})
        response=conn.getresponse()
        if response.status!=200:
            return f'模型列表 HTTP {response.status}'
        names=[item['id'] for item in json.loads(response.read(1048576))['data']]
        if ds.MODEL in names:
            return '列表包含 V4.1 Flash，但调用未通过。'
        others=[x for x in names if re.fullmatch('deepseek[-a-zA-Z0-9._]{1,48}',x)]
        return '列表未列出 V4.1 Flash。其他 DeepSeek 模型 '+('、'.join(others[:5]) or '未列出')
    except Exception:
        return '无法读取模型列表。'
    finally:
        conn.close()


def main():
    root=tk.Tk()
    root.title('商家营销助手 · 配置 DeepSeek')
    root.resizable(False,False)
    root.geometry('+220+160')
    frame=ttk.Frame(root,padding=22)
    frame.pack()
    ttk.Label(frame,text='丛茂智算 · DeepSeek V4.1 Flash',font=('Microsoft YaHei',14,'bold')).pack(anchor='w')
    ttk.Label(frame,text='仅填写 api-cmrouter.congmaotech.com 的 API Key。\n将发起一次简短文本测试，可能计费。通过后由 Windows 加密保存。\n503 时加密暂存并查询模型列表，验证通过前保持原服务。',justify='left').pack(anchor='w',pady=10)
    field=ttk.Entry(frame,width=60,show='●')
    field.pack(fill='x')
    status=ttk.Label(frame,wraplength=415,text='请粘贴密钥，无需 Bearer 前缀。')
    if PENDING.exists():
        status.configure(text='已暂存，留空点击验证即可重试。')
    status.pack(anchor='w',pady=10)
    answers=queue.Queue()
    def validate(key):
        try:
            result=ds.ask('只输出 JSON 对象。', '请返回 {"ok":true}',key=key)
            if result.get('ok') is not True:
                raise ds.TextError('模型未通过 JSON 对话测试，请检查渠道。')
            ds.FILE.parent.mkdir(exist_ok=True)
            video_key.save(ds.FILE,key)
            try: PENDING.unlink(missing_ok=True)
            except OSError: pass
            answers.put('')
        except ds.TextError as e:
            msg=str(e)
            if '503' in msg:
                try:
                    ds.FILE.parent.mkdir(exist_ok=True)
                    video_key.save(PENDING,key)
                    msg+='已加密暂存，未启用。'
                except Exception:
                    msg+='暂存失败。'
                msg+='\n'+models(key)
            answers.put(msg)
        except Exception:
            answers.put('未能保存，请检查密钥格式或本机权限。')
    def poll():
        try: error=answers.get_nowait()
        except queue.Empty:
            root.after(200,poll)
            return
        if not error:
            field.configure(state='normal')
            field.delete(0,'end')
            status.configure(text='已验证并加密保存。系统环境变量和 .env 优先，如已配置请同步修改并重启服务。')
            root.after(2400,root.destroy)
        else:
            field.configure(state='normal')
            button.configure(state='normal')
            status.configure(text=error)
    def save():
        key=field.get().strip()
        if not key and PENDING.exists():
            try: key=video_key.load(PENDING)
            except (ValueError,OSError): key=''
        if not video_key.valid(key):
            status.configure(text='请检查 Key 格式，不要带空格或 Bearer。')
            return
        button.configure(state='disabled')
        field.configure(state='disabled')
        status.configure(text='正在测试 DeepSeek 文本通道…')
        threading.Thread(target=validate,args=(key,),daemon=True).start()
        root.after(200,poll)
    button=ttk.Button(frame,text='验证并加密保存',command=save)
    button.pack(side='right')
    ttk.Button(frame,text='取消',command=root.destroy).pack(side='left')
    field.focus_set()
    root.mainloop()


if __name__=='__main__':
    main()
