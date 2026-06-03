// Secure memory key storage
let memoryApiKey = '';

// Safe API Wrappers & Fallbacks (Prevents script crashes outside extension context)
const hasChrome = typeof chrome !== 'undefined';
const storageLocal = (hasChrome && chrome.storage && chrome.storage.local) ? chrome.storage.local : {
  get: (keys, cb) => {
    const res = {};
    keys.forEach(k => res[k] = localStorage.getItem(k));
    cb(res);
  },
  set: (obj, cb) => {
    Object.keys(obj).forEach(k => localStorage.setItem(k, obj[k]));
    if (cb) cb();
  }
};

const storageSession = (hasChrome && chrome.storage && chrome.storage.session) ? chrome.storage.session : {
  get: (keys, cb) => {
    const res = {};
    keys.forEach(k => res[k] = sessionStorage.getItem(k));
    cb(res);
  },
  set: (obj, cb) => {
    Object.keys(obj).forEach(k => sessionStorage.setItem(k, obj[k]));
    if (cb) cb();
  },
  remove: (keys, cb) => {
    if (Array.isArray(keys)) keys.forEach(k => sessionStorage.removeItem(k));
    else sessionStorage.removeItem(keys);
    if (cb) cb();
  }
};

const tabsAPI = (hasChrome && chrome.tabs) ? chrome.tabs : null;
const scriptingAPI = (hasChrome && chrome.scripting) ? chrome.scripting : null;

// Detect Chrome's experimental built-in local Gemini Nano AI API (Prompt API)
const localAI = (typeof ai !== 'undefined') ? ai : null;

// Global tab content cache to support instant regeneration
let activeTabCache = null;

// Check if the page is an email thread, message, or contact page
function isEmailOrContactPage(text, title) {
  const content = (text || '').toLowerCase();
  const pageTitle = (title || '').toLowerCase();
  
  // Conversational markers or email structures
  const hasConversational = /\b(dear|hi|hello|hey|cheers|sincerely|best regards|regards|thanks|thank you)\b/i.test(content) ||
                            /\b(from|to|subject|sent|date|reply-to):\b/i.test(content);
                            
  const hasContactTitle = /\b(contact|support|email|ticket|feedback|message|inquiry|thread|reply)\b/i.test(pageTitle) ||
                          /\b(contact|support|submit feedback|send message|write to us)\b/i.test(content);
                          
  return hasConversational || hasContactTitle;
}

// Main Initialization
function initializeExtension() {
  console.log('[AI Copilot] initializeExtension running.');

  // DOM Elements
  const settingsToggle = document.getElementById('settings-toggle');
  const settingsPanel = document.getElementById('settings-panel');
  const loadingPanel = document.getElementById('loading-panel');
  const dashboardPanel = document.getElementById('dashboard-panel');
  
  const apiKeyInput = document.getElementById('api-key-input');
  const toggleKeyVisibility = document.getElementById('toggle-key-visibility');
  const securityModeSelect = document.getElementById('select-security-mode');
  const modelSelect = document.getElementById('select-model');
  const saveSettingsBtn = document.getElementById('save-settings-btn');
  
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');
  
  const insightSummary = document.getElementById('insight-summary');
  const insightPoints = document.getElementById('insight-points');
  const insightActions = document.getElementById('insight-actions');
  
  const replyTone = document.getElementById('select-reply-tone');
  const replyContext = document.getElementById('reply-context');
  const regenerateDraftBtn = document.getElementById('regenerate-draft-btn');
  const draftText = document.getElementById('draft-text');
  
  const copyActiveBtn = document.getElementById('copy-active-btn');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const manualTextInput = document.getElementById('manual-text-input');
  const analyzeManualBtn = document.getElementById('analyze-manual-btn');

  // Verify elements are present
  const elements = [
    settingsToggle, settingsPanel, loadingPanel, dashboardPanel,
    apiKeyInput, toggleKeyVisibility, securityModeSelect, modelSelect, saveSettingsBtn,
    insightSummary, insightPoints, insightActions,
    replyTone, replyContext, regenerateDraftBtn, draftText,
    copyActiveBtn, statusDot, statusText,
    manualTextInput, analyzeManualBtn
  ];

  if (elements.some(el => el === null)) {
    console.warn('[AI Copilot] Missing DOM elements. Script halted.');
    return;
  }

  // Bind custom selectors & standard click listeners
  setupCustomDropdowns();
  setupEvents();

  // Initial Load Flow
  try {
    storageLocal.get(['openai_model', 'security_mode'], (localData) => {
      const savedModel = localData.openai_model || 'gpt-4o-mini';
      const savedSecurity = localData.security_mode || 'session';
      
      setCustomSelectValue('select-model', savedModel);
      setCustomSelectValue('select-security-mode', savedSecurity);

      // Check key storage state
      if (savedSecurity === 'session') {
        storageSession.get(['openai_api_key'], (sessionData) => {
          if (sessionData.openai_api_key) {
            apiKeyInput.value = sessionData.openai_api_key;
          }
          // Always run analysis immediately on startup (zero-friction)
          runAllInOneAnalysis();
        });
      } else {
        runAllInOneAnalysis();
      }
    });
  } catch (err) {
    console.warn('[AI Copilot] Storage initialization error:', err);
    runAllInOneAnalysis();
  }

  // Setup Custom Dropdowns Event Handlers
  function setupCustomDropdowns() {
    const dropdowns = document.querySelectorAll('.custom-select');
    
    dropdowns.forEach(dropdown => {
      const trigger = dropdown.querySelector('.custom-select-trigger');
      const options = dropdown.querySelectorAll('.custom-option');
      
      trigger.onclick = (e) => {
        e.stopPropagation();
        dropdowns.forEach(other => {
          if (other !== dropdown) other.classList.remove('active');
        });
        dropdown.classList.toggle('active');
      };
      
      options.forEach(opt => {
        opt.onclick = (e) => {
          e.stopPropagation();
          const val = opt.getAttribute('data-value');
          dropdown.setAttribute('data-value', val);
          
          const triggerSpan = trigger.querySelector('span');
          if (triggerSpan) triggerSpan.textContent = opt.textContent;
          
          options.forEach(o => o.classList.remove('selected'));
          opt.classList.add('selected');
          
          dropdown.classList.remove('active');

          if (dropdown.id === 'select-reply-tone') {
            regenerateEmailDraftOnly();
          }
        };
      });
    });
    
    document.addEventListener('click', () => {
      dropdowns.forEach(d => d.classList.remove('active'));
    });
  }

  // Set custom select value programmatically
  function setCustomSelectValue(containerId, value) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.setAttribute('data-value', value);
    
    const triggerSpan = container.querySelector('.custom-select-trigger span');
    const options = container.querySelectorAll('.custom-option');
    
    options.forEach(opt => {
      if (opt.getAttribute('data-value') === value) {
        opt.classList.add('selected');
        if (triggerSpan) triggerSpan.textContent = opt.textContent;
      } else {
        opt.classList.remove('selected');
      }
    });
  }

  function setupEvents() {
    // Toggle API Key Visibility
    toggleKeyVisibility.onclick = () => {
      if (apiKeyInput.type === 'password') {
        apiKeyInput.type = 'text';
        toggleKeyVisibility.textContent = 'Hide';
      } else {
        apiKeyInput.type = 'password';
        toggleKeyVisibility.textContent = 'Show';
      }
    };

    // Save Settings Button
    saveSettingsBtn.onclick = () => {
      const apiKey = apiKeyInput.value.trim();
      const securityMode = securityModeSelect.getAttribute('data-value');
      const model = modelSelect.getAttribute('data-value');

      if (!apiKey) {
        apiKeyInput.classList.add('input-error');
        updateStatus('error', 'Enter a valid API key');
        return;
      }

      storageLocal.set({
        openai_model: model,
        security_mode: securityMode
      });

      if (securityMode === 'session') {
        storageSession.set({ openai_api_key: apiKey }, () => {
          memoryApiKey = '';
          settingsToggle.classList.remove('active');
          runAllInOneAnalysis(); // Re-run analysis with newly configured API key
        });
      } else {
        memoryApiKey = apiKey;
        storageSession.remove('openai_api_key');
        settingsToggle.classList.remove('active');
        runAllInOneAnalysis(); // Re-run analysis with newly configured API key
      }
    };

    // Header Settings Button
    settingsToggle.onclick = () => {
      if (settingsPanel.classList.contains('hidden')) {
        showPanel('settings');
      } else {
        showPanel('dashboard');
      }
    };

    // Tabs Switcher
    tabButtons.forEach(btn => {
      btn.onclick = () => {
        tabButtons.forEach(b => b.classList.remove('active'));
        tabPanels.forEach(p => p.classList.add('hidden'));
        
        btn.classList.add('active');
        const targetTabId = btn.getAttribute('data-tab');
        document.getElementById(targetTabId).classList.remove('hidden');
      };
    });

    // Copy Active Tab Content Button
    copyActiveBtn.onclick = () => {
      const activeTabBtn = document.querySelector('.tab-btn.active');
      const activeTabName = activeTabBtn ? activeTabBtn.getAttribute('data-tab') : 'tab-insights';
      let textToCopy = '';

      if (activeTabName === 'tab-insights') {
        // Compile insights text
        const summary = insightSummary.textContent;
        const points = Array.from(insightPoints.querySelectorAll('.insight-list-item')).map(el => el.textContent).join('\n');
        const actions = Array.from(insightActions.querySelectorAll('.insight-list-item')).map(el => el.textContent).join('\n');
        
        textToCopy = `SUMMARY:\n${summary}\n\nKEY TAKEAWAYS:\n${points}\n\nACTION ITEMS:\n${actions}`;
      } else {
        // Copy draft email text
        textToCopy = draftText.textContent;
      }

      if (!textToCopy) return;

      navigator.clipboard.writeText(textToCopy).then(() => {
        const btnSpan = copyActiveBtn.querySelector('span');
        btnSpan.textContent = 'Copied!';
        setTimeout(() => {
          btnSpan.textContent = 'Copy Active View';
        }, 1500);
      });
    };

    // Clean input-glow error when typing
    apiKeyInput.oninput = () => {
      apiKeyInput.classList.remove('input-error');
      updateStatus('idle', 'Ready');
    };

    // Regenerate Draft Button
    regenerateDraftBtn.onclick = async () => {
      await regenerateEmailDraftOnly();
    };

    // Trigger draft regeneration when pressing Enter inside the instruction textarea (without shift)
    replyContext.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        regenerateEmailDraftOnly();
      }
    };

    // Analyze Manual Text Button Click
    analyzeManualBtn.onclick = async () => {
      const text = manualTextInput.value.trim();
      if (!text) {
        manualTextInput.classList.add('input-error');
        updateStatus('error', 'Enter text to analyze');
        return;
      }
      await runAllInOneAnalysis(text);
    };

    // Clean manual text error state on input
    manualTextInput.oninput = () => {
      manualTextInput.classList.remove('input-error');
      updateStatus('idle', 'Ready');
    };
  }

  // Helper: Retrieve active key
  function getLoadedApiKey() {
    return new Promise((resolve) => {
      if (memoryApiKey) {
        resolve(memoryApiKey);
        return;
      }
      storageSession.get(['openai_api_key'], (data) => {
        resolve(data.openai_api_key || '');
      });
    });
  }

  // Panel Toggling
  function showPanel(panelName) {
    settingsPanel.classList.add('hidden');
    loadingPanel.classList.add('hidden');
    dashboardPanel.classList.add('hidden');

    if (panelName === 'settings') {
      settingsPanel.classList.remove('hidden');
      settingsToggle.classList.add('active');
    } else if (panelName === 'loading') {
      loadingPanel.classList.remove('hidden');
      settingsToggle.classList.remove('active');
    } else if (panelName === 'dashboard') {
      dashboardPanel.classList.remove('hidden');
      settingsToggle.classList.remove('active');
    }
  }

  // Footer status updater
  function updateStatus(state, message) {
    statusDot.className = `dot ${state}`;
    statusText.textContent = message;
  }

  // Local Offline Summarizer (Algorithm-based extraction)
  function runLocalSummarize(text, sentenceCount = 3) {
    const cleanText = (text || '').trim();
    if (!cleanText) {
      return {
        summary: 'No readable text content was found on this page. Please make sure the tab contains actual article, email, or webpage text.',
        points: [],
        actions: ['Ensure the page has readable text and try reloading.']
      };
    }

    const sentences = cleanText.match(/[^.!?\n]+[.!?\n]+/g) || [cleanText];
    const cleanedSentences = sentences
      .map(s => s.trim())
      .filter(s => {
        const low = s.toLowerCase();
        return s.length > 20 && s.length < 250 &&
               !low.includes('cookie') &&
               !low.includes('sign in') &&
               !low.includes('log in') &&
               !low.includes('sign up') &&
               !low.includes('privacy policy') &&
               !low.includes('terms of service') &&
               !low.includes('terms of use') &&
               !low.includes('all rights reserved') &&
               !low.includes('javascript') &&
               !low.includes('browser') &&
               !low.includes('skip to');
      });

    if (cleanedSentences.length === 0) {
      return {
        summary: 'No substantial sentences were extracted. The page might contain only menus, layout links, or short fragments.',
        points: ['Found short fragments: ' + cleanText.slice(0, 150)],
        actions: ['Try running the copilot on a page with structured paragraph text.']
      };
    }

    const stopWords = new Set(['the', 'and', 'but', 'this', 'that', 'with', 'from', 'your', 'will', 'have', 'were', 'they', 'about', 'been', 'their', 'there', 'what', 'would', 'more', 'when', 'some', 'than', 'them']);
    const words = cleanText.toLowerCase().match(/\b[a-z]{3,}\b/g) || [];
    const wordFreq = {};
    
    words.forEach(w => {
      if (!stopWords.has(w)) {
        wordFreq[w] = (wordFreq[w] || 0) + 1;
      }
    });

    const sentenceScores = [];
    cleanedSentences.forEach((sentence, idx) => {
      const sWords = sentence.toLowerCase().match(/\b[a-z]{3,}\b/g) || [];
      let score = 0;
      sWords.forEach(w => {
        if (wordFreq[w]) score += wordFreq[w];
      });
      sentenceScores.push({
        index: idx,
        text: sentence,
        score: score / Math.sqrt(sWords.length || 1)
      });
    });

    if (sentenceScores.length === 0) {
      return {
        summary: cleanedSentences[0],
        points: cleanedSentences.slice(0, sentenceCount),
        actions: ['No immediate actions detected.']
      };
    }

    sentenceScores.sort((a, b) => b.score - a.score);
    const selected = sentenceScores.slice(0, sentenceCount);
    selected.sort((a, b) => a.index - b.index);

    // Derive action items by checking for verbs or task keywords
    const actions = cleanedSentences
      .filter(s => /\b(need to|must|should|action|todo|verify|fix|submit|update|draft|email)\b/i.test(s))
      .slice(0, 2);

    const bestSummary = sentenceScores[0] ? sentenceScores[0].text : cleanedSentences[0];

    return {
      summary: bestSummary,
      points: selected.map(s => s.text),
      actions: actions.length > 0 ? actions : ['No immediate actions detected.']
    };
  }

  // Local Offline Draft Generator (Template-based builder)
  function runLocalDraft(tone, context, title, url) {
    const greeting = tone === 'friendly' ? 'Hey there!' : 'Dear Team,';
    const signoff = tone === 'friendly' ? 'Cheers,\n[Your Name]' : 'Best regards,\n[Your Name]';
    
    let body = '';
    if (tone === 'friendly') {
      body = `I was just reviewing "${title}" at ${url}.\n\nIt looks really interesting! ${context ? `Regarding your focus: "${context}", let's sync up on this soon.` : 'I wanted to share my feedback and discuss next steps whenever you have a moment.'}`;
    } else if (tone === 'persuasive') {
      body = `I hope this email finds you well. I was analyzing "${title}" and identified several key areas where we can optimize performance.\n\n${context ? `Specifically focusing on "${context}", I would love to share a proposal detailing how we can automate these processes for you.` : 'I have put together a short workflow detailing how our integrations can streamline these operations.'}`;
    } else if (tone === 'concise') {
      body = `Read through "${title}". ${context ? `Regarding "${context}": let's execute the next steps.` : 'Looks good. Let me know when you have time for a brief call.'}`;
    } else {
      body = `I am writing to follow up on the information detailed in "${title}" (${url}).\n\nI have completed a review of the page details. ${context ? `In response to your query regarding "${context}", I recommend scheduling a brief meeting to coordinate.` : 'Please let me know your availability for a follow-up call.'}`;
    }

    return `${greeting}\n\n${body}\n\n${signoff}`;
  }

  // Active Tab Scraper
  function getActiveTabContent() {
    return new Promise((resolve, reject) => {
      if (!tabsAPI || !scriptingAPI) {
        console.warn('[AI Copilot] Running in browser simulation mode.');
        setTimeout(() => {
          resolve({
            title: 'AI Automation Workflow Guide',
            url: 'https://example.com/automation-guide',
            text: 'Artificial Intelligence is revolutionizing workflow automation. By utilizing API triggers and web integrations, developers can automate emails, clean up data, and audit store performance. Using automation helps startups save hours of manual outreach labor. AI integrations let developers connect tools like databases, CRMs, and email platforms without coding custom servers. You should verify your active API keys first and update the workflow config immediately.'
          });
        }, 500);
        return;
      }

      tabsAPI.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs || tabs.length === 0) {
          reject(new Error('No active browser tab detected.'));
          return;
        }

        const tab = tabs[0];
        if (!tab.url) {
          reject(new Error('Cannot read a blank page. Please open a website.'));
          return;
        }

        const url = tab.url.toLowerCase();
        if (url.startsWith('chrome://') || 
            url.startsWith('edge://') || 
            url.startsWith('about:') || 
            url.startsWith('chrome-extension://') || 
            url.includes('chrome.google.com/webstore') || 
            url.includes('chromewebstore.google.com') ||
            url.includes('microsoftedge.microsoft.com/addons')) {
          reject(new Error('Cannot access browser system or web store pages. Please open a standard website.'));
          return;
        }

        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            return document.body ? (document.body.innerText || document.body.textContent || '') : '';
          }
        }, (results) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else if (results && results[0]) {
            resolve({
              title: tab.title,
              url: tab.url,
              text: results[0].result
            });
          } else {
            reject(new Error('Failed to retrieve content from tab.'));
          }
        });
      });
    });
  }

  // Core All-in-One Analysis
  async function runAllInOneAnalysis(customText = null) {
    updateStatus('running', 'AI is thinking...');
    showPanel('loading');
    
    // Add artificial delay of 2 seconds for premium "thinking" look
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    try {
      let tabContent;
      if (customText !== null) {
        tabContent = {
          title: 'Custom Workspace Text',
          url: 'Direct Entry',
          text: customText
        };
      } else {
        tabContent = await getActiveTabContent();
      }
      activeTabCache = tabContent; // Cache text for regeneration
      
      const apiKey = await getLoadedApiKey();
      
      // CASE A: OFFLINE Fallback (Gemini Nano or Local Extractive Algorithm)
      if (!apiKey) {
        const isGeminiNanoSupported = !!(localAI && (localAI.assistant || localAI.languageModel));

        if (isGeminiNanoSupported) {
          console.log('[AI Copilot] Prompt API running.');
          updateStatus('running', 'Local AI thinking...');
          
          let session;
          if (localAI.languageModel) {
            session = await localAI.languageModel.create();
          } else {
            session = await localAI.assistant.create();
          }

          const promptText = `Analyze the web page text content provided.
          Format your response EXACTLY like this (do not add conversational intro, use exactly these === separators):
          ===SUMMARY===
          [A brief 2-sentence summary of the page]
          ===POINTS===
          • [Key takeaway 1]
          • [Key takeaway 2]
          • [Key takeaway 3]
          ===ACTIONS===
          • [Action item or task detected in text, or "No immediate actions found."]
          • [Action item 2]
          ===EMAIL===
          [Suggested professional email draft responding to page context]
          
          Page Text Content:\n${tabContent.text.slice(0, 3800)}`;

          const aiReply = await session.prompt(promptText);
          session.destroy();

          parseAndRenderStructuredOutput(aiReply, `🤖 [Local Gemini Nano AI]`);
        } 
        else {
          console.log('[AI Copilot] Running offline algorithms.');
          const localInsights = runLocalSummarize(tabContent.text);
          const localEmail = runLocalDraft('professional', '', tabContent.title, tabContent.url);
          
          renderLocalOfflineOutput(localInsights, localEmail);
        }
        return;
      }

      // CASE B: OPENAI Cloud completions
      const localConfig = await new Promise((resolve) => {
        storageLocal.get(['openai_model'], resolve);
      });
      const model = modelSelect.getAttribute('data-value') || 'gpt-4o-mini';
      const sanitizedText = tabContent.text.slice(0, 5000);

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model,
          messages: [
            {
              role: 'system',
              content: `You are an elite research assistant. Analyze the text content of the page provided. 
              Format your response EXACTLY like this (use exactly these === delimiters, do not include markdown blocks or intros):
              ===SUMMARY===
              [A brief 2-sentence summary of the page]
              ===POINTS===
              • [Key takeaway 1]
              • [Key takeaway 2]
              • [Key takeaway 3]
              ===ACTIONS===
              • [Action item or task detected in text, or "No immediate actions found."]
              ===EMAIL===
              [Suggested professional email draft responding to page context]`
            },
            {
              role: 'user',
              content: `Page Title: ${tabContent.title}\nPage URL: ${tabContent.url}\n\nContent:\n${sanitizedText}`
            }
          ],
          temperature: 0.6
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error?.message || `HTTP Error ${response.status}`);
      }

      const data = await response.json();
      const aiReply = data.choices[0].message.content.trim();

      parseAndRenderStructuredOutput(aiReply);

    } catch (error) {
      console.warn('[AI Copilot] Analysis failed:', error);
      updateStatus('error', 'Analysis Failed');
      
      // Fallback to local algorithms if API fails during runtime
      if (activeTabCache) {
        const localInsights = runLocalSummarize(activeTabCache.text);
        const localEmail = runLocalDraft('professional', '', activeTabCache.title, activeTabCache.url);
        renderLocalOfflineOutput(localInsights, localEmail, `⚠️ Cloud Failed. Offline fallback: ${error.message}`);
      } else {
        renderErrorOutput(error.message);
      }
    }
  }

  // Programmatically switch active tab
  function activateTab(tabId) {
    tabButtons.forEach(btn => {
      if (btn.getAttribute('data-tab') === tabId) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
    tabPanels.forEach(panel => {
      if (panel.id === tabId) {
        panel.classList.remove('hidden');
      } else {
        panel.classList.add('hidden');
      }
    });
  }

  // Parse structured AI reply via delimiters
  function parseAndRenderStructuredOutput(aiResponse, prefixLabel = '') {
    const parts = aiResponse.split(/===[A-Z]+===/);
    
    // parts[0] is everything before ===SUMMARY===
    const summaryText = (parts[1] || 'No summary generated.').trim();
    const pointsText = (parts[2] || '').trim();
    const actionsText = (parts[3] || '').trim();
    const emailText = (parts[4] || '').trim();

    // 1. Render Summary
    insightSummary.textContent = prefixLabel ? `${prefixLabel}\n\n${summaryText}` : summaryText;

    // 2. Render Key Points List
    insightPoints.innerHTML = '';
    const points = pointsText.split('\n').map(p => p.replace(/^[•\-\*\s]+/, '').trim()).filter(p => p.length > 0);
    if (points.length > 0) {
      points.forEach(pt => {
        const el = document.createElement('div');
        el.className = 'insight-list-item';
        el.textContent = pt;
        insightPoints.appendChild(el);
      });
    } else {
      insightPoints.innerHTML = '<div class="insight-list-item">No key insights extracted.</div>';
    }

    // 3. Render Action Items List
    insightActions.innerHTML = '';
    const actions = actionsText.split('\n').map(a => a.replace(/^[•\-\*\s]+/, '').trim()).filter(a => a.length > 0);
    if (actions.length > 0) {
      actions.forEach(act => {
        const el = document.createElement('div');
        el.className = 'insight-list-item';
        el.textContent = act;
        insightActions.appendChild(el);
      });
    } else {
      insightActions.innerHTML = '<div class="insight-list-item">No action items detected.</div>';
    }

    // 4. Render Email Draft
    const context = replyContext.value.trim();
    const isEligible = isEmailOrContactPage(activeTabCache.text, activeTabCache.title);
    if (!isEligible && !context) {
      draftText.innerHTML = `<span class="error-text">📧 No active email thread or contact context detected on this page.</span><br><br>Please enter a quick instruction in the <b>"Focus Instruction"</b> box above (e.g., <i>"Write a cold email"</i> or <i>"Ask for details"</i>) and press Enter to generate a custom draft.`;
    } else {
      draftText.textContent = emailText;
    }

    showPanel('dashboard');
    activateTab('tab-insights');
    updateStatus('success', 'Complete');
  }

  // Render Local Offline Fallback
  function renderLocalOfflineOutput(insights, emailDraft, errorNotice = '') {
    insightSummary.textContent = errorNotice 
      ? `${errorNotice}\n\n${insights.summary}`
      : `📢 [Offline Mode] (Add an API key in settings for advanced cloud AI)\n\n${insights.summary}`;
    
    // Key points
    insightPoints.innerHTML = '';
    insights.points.forEach(pt => {
      const el = document.createElement('div');
      el.className = 'insight-list-item';
      el.textContent = pt;
      insightPoints.appendChild(el);
    });

    // Action items
    insightActions.innerHTML = '';
    insights.actions.forEach(act => {
      const el = document.createElement('div');
      el.className = 'insight-list-item';
      el.textContent = act;
      insightActions.appendChild(el);
    });

    // Email
    const context = replyContext.value.trim();
    const isEligible = isEmailOrContactPage(activeTabCache.text, activeTabCache.title);
    if (!isEligible && !context) {
      draftText.innerHTML = `<span class="error-text">📧 No active email thread or contact context detected on this page.</span><br><br>Please enter a quick instruction in the <b>"Focus Instruction"</b> box above (e.g., <i>"Write a cold email"</i> or <i>"Ask for details"</i>) and press Enter to generate a custom draft.`;
    } else {
      draftText.textContent = emailDraft;
    }

    showPanel('dashboard');
    activateTab('tab-insights');
    updateStatus('success', 'Complete');
  }

  // Render a clean error state across all cards
  function renderErrorOutput(message) {
    insightSummary.innerHTML = `<span class="error-text">Error:</span> ${message}<br><br>💡 <b>Tip:</b> Click the <b>"Manual Input"</b> tab above to paste page details manually and get insights immediately!`;
    insightPoints.innerHTML = '<div class="insight-list-item">Unavailable due to page error.</div>';
    insightActions.innerHTML = '<div class="insight-list-item">Unavailable due to page error.</div>';
    draftText.textContent = `Drafting is unavailable. Please ensure you are on a standard webpage or use manual input.`;
    showPanel('dashboard');
    activateTab('tab-insights');
    updateStatus('error', 'Analysis Failed');
  }

  // Partial Regeneration: Only updates the draft email tab
  async function regenerateEmailDraftOnly() {
    if (!activeTabCache) {
      alert('No active page content found. Try reloading.');
      return;
    }

    const tone = replyTone.getAttribute('data-value') || 'professional';
    const context = replyContext.value.trim();
    const isEligible = isEmailOrContactPage(activeTabCache.text, activeTabCache.title);

    if (!isEligible && !context) {
      draftText.innerHTML = `<span class="error-text">Focus Instruction Required</span><br><br>Since this page is not recognized as an email thread, please enter a quick prompt or paste email details in the <b>"Focus Instruction"</b> box above (e.g. <i>"Write a cold email"</i>) to draft a reply.`;
      updateStatus('success', 'Complete');
      return;
    }

    updateStatus('running', 'Rewriting Email...');
    draftText.textContent = 'Regenerating draft with new tone...';
    
    // Add artificial delay of 1.5 seconds for premium draft generation look
    await new Promise(resolve => setTimeout(resolve, 1500));

    try {
      const apiKey = await getLoadedApiKey();

      // CASE A: Offline Local Generator
      if (!apiKey) {
        const isGeminiNanoSupported = !!(localAI && (localAI.assistant || localAI.languageModel));

        if (isGeminiNanoSupported) {
          let session;
          if (localAI.languageModel) {
            session = await localAI.languageModel.create();
          } else {
            session = await localAI.assistant.create();
          }
          const prompt = `Draft a short email reply to this page content. Tone: ${tone}. Instructions: ${context || 'Acknowledge receipt.'}\n\nPage Context:\n${activeTabCache.text.slice(0, 3800)}`;
          const res = await session.prompt(prompt);
          session.destroy();
          
          draftText.textContent = `🤖 [Local Gemini Nano AI]\n\n${res}`;
        } else {
          // Algorithmic template
          const res = runLocalDraft(tone, context, activeTabCache.title, activeTabCache.url);
          draftText.textContent = `📢 [Offline Mode]\n\n${res}`;
        }
        updateStatus('success', 'Complete');
        return;
      }

      // CASE B: Cloud OpenAI Generator
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: modelSelect.getAttribute('data-value') || 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content: `You are an elite business assistant. Draft a professional email reply based on the page context provided. 
              Tone of the email: ${tone}.
              Specific request/focus for the response: ${context || 'Acknowledge receipt and follow up logically.'}
              Ensure the format is clean with placeholders for names and signatures.`
            },
            {
              role: 'user',
              content: `Page Content/Email Thread:\n${activeTabCache.text.slice(0, 5000)}`
            }
          ],
          temperature: 0.6
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP Error ${response.status}`);
      }

      const data = await response.json();
      const aiReply = data.choices[0].message.content.trim();

      draftText.textContent = aiReply;
      updateStatus('success', 'Complete');

    } catch (error) {
      console.warn('[AI Copilot] Draft regeneration failed:', error);
      updateStatus('error', 'Draft Failed');
      draftText.innerHTML = `<span class="error-text">Regeneration Failed:</span> ${error.message}`;
    }
  }
}

// Avoid DOMContentLoaded race conditions on startup
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeExtension);
} else {
  initializeExtension();
}
