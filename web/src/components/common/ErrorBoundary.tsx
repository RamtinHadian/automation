import React from 'react';

/** A page that crashes while drawing used to leave a blank (dark) screen; now the person sees a short message and can go on. */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode; inline?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Hoormand: a page failed to draw', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div dir="rtl" className={this.props.inline ? 'p-4' : 'min-h-screen flex items-center justify-center p-4 bg-[#FAF5F1]'}>
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-5 text-center space-y-3 shadow-sm">
          <div className="text-sm font-black text-rose-700">این بخش نتوانست باز شود</div>
          <p className="text-[12px] font-bold text-[#8C6F66] leading-6">
            مشکلی در نمایش این صفحه پیش آمد. اطلاعات شما سالم است. یک بار «بارگذاری دوباره» را بزنید؛ اگر باز هم شد، متن زیر را برای پشتیبانی بفرستید.
          </p>
          <pre dir="ltr" className="text-[10px] text-left bg-[#FAF5F1] rounded-xl p-2 overflow-auto max-h-28 whitespace-pre-wrap break-words">{String(this.state.error.message || this.state.error)}</pre>
          <div className="flex gap-2 justify-center">
            <button type="button" onClick={() => this.setState({ error: null })} className="px-3 py-1.5 rounded-xl text-[11px] font-black border border-[#EBDBCE] cursor-pointer">تلاش دوباره</button>
            <button type="button" onClick={() => window.location.reload()} className="px-3 py-1.5 rounded-xl text-[11px] font-black bg-violet-600 text-white cursor-pointer">بارگذاری دوباره</button>
          </div>
        </div>
      </div>
    );
  }
}
