/**
 * Alpha123 空投日历 - 服务器 (Playwright版)
 * 使用 Playwright 绕过 Cloudflare 获取数据
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 3000;
const TARGET_URL = 'https://alpha123.uk';

// 缓存数据
let cachedData = null;
let lastFetchTime = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5分钟缓存

// MIME 类型映射
const MIME_TYPES = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

// 使用 Playwright 获取数据
async function fetchDataWithPlaywright() {
    console.log('[Playwright] 启动浏览器获取数据...');
    
    const browser = await chromium.launch({ 
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    try {
        const context = await browser.newContext({
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        });
        
        const page = await context.newPage();
        
        // 拦截 API 响应
        let apiData = null;
        page.on('response', async (response) => {
            const responseUrl = response.url();
            if (responseUrl.includes('/api/data')) {
                try {
                    apiData = await response.json();
                    console.log('[Playwright] 成功获取 API 数据');
                } catch (e) {
                    console.error('[Playwright] 解析响应失败:', e.message);
                }
            }
        });
        
        // 访问页面
        await page.goto(`${TARGET_URL}/zh/`, { 
            waitUntil: 'networkidle',
            timeout: 30000 
        });
        
        // 等待 API 调用完成
        await page.waitForTimeout(3000);
        
        if (!apiData) {
            // 尝试直接从页面获取数据
            console.log('[Playwright] 尝试从页面脚本获取数据...');
            apiData = await page.evaluate(() => {
                // 检查全局变量
                if (window.todayAirdrops && window.upcomingAirdrops) {
                    return {
                        airdrops: [...window.todayAirdrops, ...window.upcomingAirdrops],
                        alpha_checkins: window.alphaCheckins || []
                    };
                }
                return null;
            });
        }
        
        await browser.close();
        
        if (apiData) {
            cachedData = apiData;
            lastFetchTime = Date.now();
            console.log('[Playwright] 数据获取成功，已缓存');
            return apiData;
        } else {
            throw new Error('未能获取 API 数据');
        }
        
    } catch (error) {
        await browser.close().catch(() => {});
        throw error;
    }
}

// 获取数据（带缓存）
async function getData(forceFresh = false) {
    const now = Date.now();
    
    if (!forceFresh && cachedData && (now - lastFetchTime) < CACHE_TTL) {
        console.log('[Cache] 返回缓存数据');
        return cachedData;
    }
    
    return await fetchDataWithPlaywright();
}

// 读取静态文件
function serveStatic(filePath, res) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (err, data) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end('Not Found');
            } else {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Server Error');
            }
            return;
        }

        res.writeHead(200, { 
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=3600'
        });
        res.end(data);
    });
}

// 创建服务器
const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);
    const pathname = parsedUrl.pathname;

    // 设置 CORS 头
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    // API 端点
    if (pathname === '/api/data') {
        const forceFresh = parsedUrl.query.fresh === '1';
        
        try {
            const data = await getData(forceFresh);
            res.writeHead(200, { 
                'Content-Type': 'application/json',
                'Cache-Control': 'no-cache'
            });
            res.end(JSON.stringify(data));
        } catch (error) {
            console.error('[API] 错误:', error.message);
            
            // 如果有缓存，返回缓存数据
            if (cachedData) {
                console.log('[API] 返回过期缓存数据');
                res.writeHead(200, { 
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-cache'
                });
                res.end(JSON.stringify(cachedData));
            } else {
                res.writeHead(502, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ 
                    error: 'Failed to fetch data',
                    airdrops: [],
                    alpha_checkins: []
                }));
            }
        }
        return;
    }

    // 静态文件服务
    let filePath = pathname === '/' ? '/index.html' : pathname;
    filePath = path.join(__dirname, filePath);

    // 安全检查
    const resolvedPath = path.resolve(filePath);
    const rootPath = path.resolve(__dirname);
    
    if (!resolvedPath.startsWith(rootPath)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
    }

    serveStatic(filePath, res);
});

// 预加载数据
console.log('[Init] 正在预加载数据...');
getData().then(() => {
    console.log('[Init] 预加载完成');
}).catch(err => {
    console.error('[Init] 预加载失败:', err.message);
});

// 启动服务器
server.listen(PORT, () => {
    console.log(`
=======================================================
  Alpha123 空投日历 - 复刻版 (Playwright)
  
  ✅ 服务器已启动
  📁 目录: ${__dirname}
  🌐 端口: ${PORT}
  
  🔗 访问地址:
     http://localhost:${PORT}
=======================================================
`);
});

// 定期更新缓存（每5分钟）
setInterval(async () => {
    try {
        await getData(true);
        console.log('[Scheduler] 缓存已更新');
    } catch (e) {
        console.error('[Scheduler] 更新失败:', e.message);
    }
}, CACHE_TTL);

// 错误处理
server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`❌ 端口 ${PORT} 已被占用`);
        process.exit(1);
    }
    console.error('❌ 服务器错误:', err);
});

// 优雅关闭
process.on('SIGINT', () => {
    console.log('\n\n⚠️ 正在关闭服务器...');
    server.close(() => {
        console.log('✅ 服务器已关闭');
        process.exit(0);
    });
});
