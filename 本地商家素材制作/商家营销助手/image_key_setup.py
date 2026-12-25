"""Local, masked credential entry for the personal preview only."""
from pathlib import Path
import tkinter as tk
from tkinter import messagebox
import video_key

def main():
    target=Path(__file__).resolve().parent/'.personal-video'/'image-key.dpapi'
    root=tk.Tk()
    root.title('商家营销助手 · 配置图片精修')
    root.attributes('-topmost',True)
    root.resizable(False,False)
    root.geometry('+220+180')
    tk.Label(root,text='OpenAI API Key',font=('Microsoft YaHei',13,'bold')).pack(anchor='w',padx=20,pady=(16,4))
    tk.Label(root,text='仅供本机商品精修使用，密钥将由当前 Windows 账户加密保存。\n保存后刷新预览页即可。取消将保留现有配置。',justify='left').pack(anchor='w',padx=20)
    field=tk.Entry(root,width=52,show='*',exportselection=False)
    field.pack(padx=20,pady=14,fill='x')
    def save(event=None):
        value=field.get().strip()
        if not value.startswith('sk-') or not video_key.valid(value):
            messagebox.showerror('格式有误','请输入完整的 OpenAI API Key。',parent=root)
            return
        try:
            target.parent.mkdir(exist_ok=True)
            video_key.save(target,value)
        except (OSError,ValueError):
            messagebox.showerror('未保存','无法加密保存，请检查 Windows 账户和目录权限。',parent=root)
            return
        field.delete(0,'end')
        root.destroy()
    tk.Button(root,text='加密保存',command=save,width=14).pack(side='right',padx=20,pady=(0,16))
    tk.Button(root,text='取消',command=root.destroy,width=10).pack(side='right',pady=(0,16))
    root.bind('<Return>',save)
    root.bind('<Escape>',lambda _:root.destroy())
    field.focus_force()
    root.mainloop()

if __name__=='__main__':
    main()
