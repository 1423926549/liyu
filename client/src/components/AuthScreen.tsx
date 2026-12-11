import React, { useState } from 'react';
import { api } from '../services/api.ts';
import { useApp } from '../stores/AppContext.tsx';
import { BrandLogo } from './BrandLogo.tsx';

export const AuthScreen: React.FC = () => {
  const { loginWithAuthResult } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register' && password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ username, password });
        await loginWithAuthResult(res.token, res.user);
      } else {
        const res = await api.register({ username, password });
        await loginWithAuthResult(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full w-full bg-[var(--wf-sidebar)] flex items-center justify-center p-4">
      <div className="w-full max-w-[376px] bg-white rounded-2xl border border-[var(--wf-border)] shadow-[0_12px_36px_rgba(15,23,42,0.06)] overflow-hidden">
        <div className="pt-8 pb-5 px-7 text-center border-b border-[var(--wf-border)] flex flex-col items-center">
          <BrandLogo size="md" />
          <h1 className="text-lg font-bold text-[var(--wf-text)] tracking-tight mt-3">
            梨语
          </h1>
          <p className="text-xs text-[var(--wf-text-muted)] mt-1">
            安静、轻盈的桌面即时通讯
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-3.5">
          <div className="flex rounded-xl bg-[var(--wf-sidebar)] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-1.5 rounded-lg transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-[var(--wf-text)] shadow-xs'
                  : 'text-[var(--wf-text-muted)]'
              }`}
            >
              账号登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-1.5 rounded-lg transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-[var(--wf-text)] shadow-xs'
                  : 'text-[var(--wf-text-muted)]'
              }`}
            >
              注册新账号
            </button>
          </div>

          <div>
            <label className="block text-xs text-[var(--wf-text-muted)] mb-1">
              {mode === 'login' ? '用户名 / 梨语号' : '用户名（3-24位小写字母、数字或下划线）'}
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={mode === 'login' ? '输入用户名或梨语号' : '设置登录用户名'}
              required
              className="w-full px-3.5 py-2 text-sm bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs text-[var(--wf-text-muted)] mb-1">密码</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 4 位"
              required
              className="w-full px-3.5 py-2 text-sm bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] transition-colors"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs text-[var(--wf-text-muted)] mb-1">
                确认密码
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次输入密码"
                required
                className="w-full px-3.5 py-2 text-sm bg-[var(--wf-input-bg)] border border-[var(--wf-border)] rounded-xl focus:outline-none focus:bg-white focus:border-[var(--wf-accent)] transition-colors"
              />
            </div>
          )}

          {error && (
            <div className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 rounded-xl">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-60 text-[var(--wf-accent-text)] text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            {loading ? '正在连接...' : mode === 'login' ? '登录' : '注册并登录'}
          </button>
        </form>
      </div>
    </div>
  );
};
