const copyBtn = document.getElementById('copyBtn');
const status = document.getElementById('status');
const tableList = document.getElementById('tableList');
const divider = document.getElementById('divider');
const searchBox = document.getElementById('searchBox');

let selectedIndices = new Set();
let detectedTables = [];

async function getTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab.id;
}

async function detectTables() {
  const tabId = await getTabId();
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const tables = document.querySelectorAll('table');
        return Array.from(tables).map((table, i) => {
          const rows = table.querySelectorAll('tr');
          return {
            index: i,
            rows: rows.length,
            cols: rows[0] ? rows[0].querySelectorAll('td, th').length : 0,
            preview: (rows[0]?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60)
          };
        });
      }
    });
    return results[0]?.result || [];
  } catch (e) {
    return null;
  }
}

async function copyTables(indices) {
  const tabId = await getTabId();
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: (idxs) => {
      const tables = document.querySelectorAll('table');
      return idxs.map(idx => {
        const table = tables[idx];
        if (!table) return '';
        return Array.from(table.querySelectorAll('tr'))
          .map(tr =>
            Array.from(tr.querySelectorAll('td, th'))
              .map(td => td.innerText.replace(/\s+/g, ' ').trim())
              .join('\t')
          )
          .join('\n');
      });
    },
    args: [indices]
  });
  return (results[0]?.result || []).filter(Boolean).join('\n');
}

function renderTableList(tables) {
  if (tables.length === 0) {
    status.textContent = '当前页面未检测到表格';
    status.className = 'status error';
    return;
  }
  if (tables.length === 1) {
    selectedIndices = new Set();
    status.textContent = `检测到 1 个表格 (${tables[0].rows} 行 × ${tables[0].cols} 列)`;
    status.className = 'status';
    return;
  }
  detectedTables = tables;
  searchBox.style.display = 'block';
  divider.style.display = 'block';
  selectedIndices = new Set();
  tableList.innerHTML = tables.map((t, i) => `
    <label class="table-item" data-rows="${t.rows}">
      <input type="checkbox" name="table" value="${i}">
      <div>
        <div>表格 ${i + 1} <span class="table-meta">(${t.rows} 行 × ${t.cols} 列)</span></div>
        <div class="table-meta">${t.preview}...</div>
      </div>
    </label>
  `).join('');
  copyBtn.disabled = false;
  status.textContent = `检测到 ${tables.length} 个表格，可多选后复制`;
  status.className = 'status';

  tableList.querySelectorAll('input[name="table"]').forEach(cb => {
    cb.addEventListener('change', (e) => {
      if (e.target.checked) {
        selectedIndices.add(parseInt(e.target.value));
      } else {
        selectedIndices.delete(parseInt(e.target.value));
      }
      copyBtn.disabled = selectedIndices.size === 0;
    });
  });
}

copyBtn.addEventListener('click', async () => {
  if (selectedIndices.size === 0) {
    status.textContent = '请至少选择一个表格';
    status.className = 'status error';
    return;
  }

  copyBtn.disabled = true;
  status.textContent = '复制中...';
  status.className = 'status';

  const indices = Array.from(selectedIndices).sort((a, b) => a - b);
  const text = await copyTables(indices);
  if (!text) {
    status.textContent = '复制失败，未找到表格';
    status.className = 'status error';
    copyBtn.disabled = false;
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    const lines = text.split('\n').length;
    status.textContent = `已复制 ${lines} 行到剪贴板`;
    status.className = 'status success';
  } catch {
    status.textContent = '写入剪贴板失败，请检查权限';
    status.className = 'status error';
  }
  copyBtn.disabled = false;
});

searchBox.addEventListener('input', () => {
  const val = searchBox.value.trim();
  const items = tableList.querySelectorAll('.table-item');
  if (!val) {
    items.forEach(el => {
      el.classList.remove('dimmed', 'highlighted');
    });
    return;
  }
  const rowNum = parseInt(val, 10);
  if (isNaN(rowNum)) return;

  let firstMatch = null;
  items.forEach(el => {
    if (parseInt(el.dataset.rows, 10) === rowNum) {
      el.classList.remove('dimmed');
      el.classList.add('highlighted');
      if (!firstMatch) firstMatch = el;
    } else {
      el.classList.remove('highlighted');
      el.classList.add('dimmed');
    }
  });
  if (firstMatch) {
    firstMatch.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
});

detectTables().then(tables => {
  if (tables === null) {
    status.textContent = '无法访问此页面（可能是浏览器内部页面）';
    status.className = 'status error';
  } else {
    renderTableList(tables);
  }
});
