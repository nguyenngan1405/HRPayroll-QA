import { Component, type ReactNode, type ErrorInfo } from "react";

export default class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("HRPayroll page render failed", error, info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section role="alert" className="rounded-xl border border-red-200 bg-white p-5"><h2 className="font-bold text-red-700">Không thể hiển thị trang này</h2><p className="my-2 text-sm text-slate-600">Kiểm tra dữ liệu hoặc tải lại trang. Các chức năng khác vẫn có thể sử dụng.</p><button className="btn-outline" onClick={() => this.setState({ failed: false })}>Thử lại</button></section>;
  }
}
