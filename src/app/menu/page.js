"use client";

import { useEffect, useState, useRef, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { io } from "socket.io-client";

const POS_SOCKET_URLS = String(
  process.env.NEXT_PUBLIC_POS_SOCKET_URL || (typeof window !== "undefined" ? window.location.origin : "")
)
  .split(",")
  .map((u) => u.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const formatPrice = (priceVal) => {
  if (!priceVal) return "";
  const num = typeof priceVal === "number" ? priceVal : parseFloat(priceVal.toString().replace(/[^0-9.]/g, "")) || 0;
  if (num === 0) return "";
  return `₹${Number.isInteger(num) ? num : num.toFixed(2)}`;
};

function MenuContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableParam = searchParams.get("table");
  const floorParam = searchParams.get("floor");
  const freshParam = searchParams.get("fresh");
  const floor = ["maaistaa", "club", "rooftop"].includes(floorParam?.toLowerCase())
    ? floorParam.toLowerCase()
    : "club";
  const activeTableNum = tableParam ? (parseInt(tableParam, 10) || null) : null;
  const storageScope = `${floor}_t${activeTableNum || "default"}`;
  const scopeKeys = (scope = storageScope) => ({
    name: `humtum_cust_name_${scope}`,
    mobile: `humtum_cust_mobile_${scope}`,
    time: `humtum_cust_registered_time_${scope}`,
    waiter: `humtum_waiter_${scope}`,
    order: `humtum_active_order_${scope}`,
    cart: `humtum_cart_${scope}`
  });

  const [tableNumber, setTableNumber] = useState(activeTableNum);
  const loadedScopeRef = useRef(null);
  const [recentTabletTables, setRecentTabletTables] = useState([]);
  const [serverGuest, setServerGuest] = useState(null);
  const [serverTableWaiter, setServerTableWaiter] = useState("");
  const [serverDeviceId, setServerDeviceId] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [checkingAddTable, setCheckingAddTable] = useState(false);

  useEffect(() => {
    try {
      let id = localStorage.getItem("humtum_device_id");
      if (!id) {
        id = (typeof crypto !== "undefined" && crypto.randomUUID)
          ? crypto.randomUUID()
          : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem("humtum_device_id", id);
      }
      setDeviceId(id);
    } catch {}
  }, []);
  const [waiters, setWaiters] = useState([]);
  const [waiterName, setWaiterName] = useState("");
  const [waiterAuth, setWaiterAuth] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);

  useEffect(() => {
    try {
      const savedAuth = localStorage.getItem("club17_waiter_auth");
      if (savedAuth) {
        const parsed = JSON.parse(savedAuth);
        if (parsed?.name) {
          setWaiterAuth(parsed);
          setWaiterName(parsed.name);
        }
      }
    } catch {}
    setAuthChecked(true);
  }, []);

  const handleWaiterLogin = async (e) => {
    e.preventDefault();
    if (!loginUsername.trim() || !loginPassword) {
      setLoginError("Enter username and password");
      return;
    }
    setLoginBusy(true);
    setLoginError("");
    try {
      const res = await fetch("/api/pos/waiter-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPassword })
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.waiter) {
        throw new Error(data?.error || "Invalid credentials");
      }
      setWaiterAuth(data.waiter);
      setWaiterName(data.waiter.name);
      try {
        localStorage.setItem("club17_waiter_auth", JSON.stringify(data.waiter));
        localStorage.setItem("humtum_device_waiter", data.waiter.name);
      } catch {}
      setLoginUsername("");
      setLoginPassword("");
    } catch (err) {
      setLoginError(err.message || "Login failed");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleWaiterLogout = () => {
    setWaiterAuth(null);
    setWaiterName("");
    try {
      localStorage.removeItem("club17_waiter_auth");
      localStorage.removeItem("humtum_device_waiter");
    } catch {}
  };
  const [showAddTableModal, setShowAddTableModal] = useState(false);
  const [newTableFloor, setNewTableFloor] = useState(floor);
  const [newTableInput, setNewTableInput] = useState("");
  const [addTableError, setAddTableError] = useState("");

  // Bottom Nav Tabs: "kitchen", "bar", "cart", "history"
  const [activeTab, setActiveTab] = useState("kitchen");
  
  // State for menu items
  const [menuItems, setMenuItems] = useState([]);
  const [foodCategories, setFoodCategories] = useState([]);
  const [drinkCategories, setDrinkCategories] = useState([]);
  const [inventoryCategories, setInventoryCategories] = useState([]);
  const [menuCategories, setMenuCategories] = useState([]);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSubCategory, setSelectedSubCategory] = useState("all");
  const [dietFilter, setDietFilter] = useState("all");

  // State for cart
  const [cart, setCart] = useState([]);
  
  // State for Customer Info
  const [customerName, setCustomerName] = useState("");
  const [customerMobile, setCustomerMobile] = useState("");
  const [isRegistered, setIsRegistered] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);

  // Table & Order Status from Server
  const [tableStatus, setTableStatus] = useState("idle");
  const prevTableStatusRef = useRef("idle"); // track previous status to detect busy→idle transition
  const [activeOrder, setActiveOrder] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // UI States
  const [errors, setErrors] = useState({});
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [pendingItemToAdd, setPendingItemToAdd] = useState(null);

  // Waiter Common KOTs & Kitchen Prepared Notification States
  const [waiterKots, setWaiterKots] = useState([]);
  const [waiterKotsLoading, setWaiterKotsLoading] = useState(false);
  const [showWaiterKotsModal, setShowWaiterKotsModal] = useState(false);
  const [waiterKotFilter, setWaiterKotFilter] = useState("all"); // all | active | prepared
  const [preparedPopup, setPreparedPopup] = useState(null);
  const [showStaffMenu, setShowStaffMenu] = useState(false);
  const prevWaiterKotsRef = useRef(null);

  const playWaiterChime = () => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.6);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.6);
    } catch {}
  };

  const fetchWaiterKots = async (wName = waiterAuth?.name || waiterName, silent = false) => {
    const targetName = String(wName || "").trim();
    if (!targetName) return;
    try {
      if (!silent) setWaiterKotsLoading(true);
      const res = await fetch(`/api/pos/waiter-kots?waiterName=${encodeURIComponent(targetName)}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.kots)) {
        const prevList = prevWaiterKotsRef.current;
        if (Array.isArray(prevList)) {
          const prevMap = new Map(prevList.map(k => [String(k._id), k]));
          for (const nk of data.kots) {
            const ok = prevMap.get(String(nk._id));
            if (!ok) continue;
            if (nk.status === "READY" && ok.status !== "READY") {
              playWaiterChime();
              setPreparedPopup({
                _id: nk._id,
                kotNo: nk.kotNo,
                tableNo: nk.tableNo,
                displayTableNo: nk.displayTableNo || String(nk.tableNo),
                floor: nk.floor || "club",
                waiterName: nk.waiterName,
                items: nk.items || [],
                itemOnly: false
              });
              break;
            }
            const newlyPreparedItems = (nk.items || []).filter((it, idx) => {
              const prevIt = (ok.items || [])[idx];
              return it.prepared && (!prevIt || !prevIt.prepared);
            });
            if (newlyPreparedItems.length > 0) {
              playWaiterChime();
              setPreparedPopup({
                _id: nk._id,
                kotNo: nk.kotNo,
                tableNo: nk.tableNo,
                displayTableNo: nk.displayTableNo || String(nk.tableNo),
                floor: nk.floor || "club",
                waiterName: nk.waiterName,
                items: newlyPreparedItems,
                itemOnly: true
              });
              break;
            }
          }
        }
        prevWaiterKotsRef.current = data.kots;
        setWaiterKots(data.kots);
      }
    } catch (err) {
      console.error("Failed to fetch waiter KOTs:", err);
    } finally {
      if (!silent) setWaiterKotsLoading(false);
    }
  };

  useEffect(() => {
    if (!waiterAuth?.name) return;
    prevWaiterKotsRef.current = null;
    fetchWaiterKots(waiterAuth.name, false);
    const interval = setInterval(() => {
      fetchWaiterKots(waiterAuth.name, true);
    }, 8000);
    return () => clearInterval(interval);
  }, [waiterAuth?.name]);

  // Parse table parameter and load per-table customer details, cart & active order from localStorage
  useEffect(() => {
    const scope = storageScope;
    const keys = scopeKeys(scope);
    loadedScopeRef.current = null;
    setTableNumber(activeTableNum);
    setServerGuest(null);
    setTableStatus("idle");
    prevTableStatusRef.current = "idle";

    const tabParam = searchParams.get("tab");
    if (tabParam === "bar" || tabParam === "drinks") {
      setActiveTab("bar");
    }

    if (freshParam === "1") {
      localStorage.removeItem(keys.name);
      localStorage.removeItem(keys.mobile);
      localStorage.removeItem(keys.time);
      localStorage.removeItem(keys.order);
      localStorage.removeItem(keys.cart);
      localStorage.removeItem(keys.waiter);
      setCustomerName("");
      setCustomerMobile("");
      setIsRegistered(false);
      setActiveOrder(null);
      setCart([]);
      setShowRegisterModal(true);
      if (activeTableNum) {
        router.replace(`/menu?table=${activeTableNum}&floor=${encodeURIComponent(floor)}`);
      }
    }

    // Load waiter name from authenticated waiter login
    const savedAuthName = (() => {
      try {
        const raw = localStorage.getItem("club17_waiter_auth");
        return raw ? (JSON.parse(raw)?.name || "") : "";
      } catch { return ""; }
    })();
    if (savedAuthName) {
      setWaiterName(savedAuthName);
    } else {
      const savedTableWaiter = freshParam === "1" ? "" : (localStorage.getItem(keys.waiter) || "");
      const deviceWaiter = localStorage.getItem("humtum_device_waiter") || "";
      setWaiterName(savedTableWaiter || deviceWaiter);
    }

    // Load local customer profile for THIS specific floor + table only (expires after 24 hours)
    const savedName = freshParam === "1" ? null : localStorage.getItem(keys.name);
    const savedMobile = freshParam === "1" ? null : localStorage.getItem(keys.mobile);
    const savedTime = freshParam === "1" ? null : localStorage.getItem(keys.time);

    const oneDayMs = 24 * 60 * 60 * 1000;
    const isStillValid = savedTime && (Date.now() - parseInt(savedTime, 10) < oneDayMs);

    if (savedName && savedMobile && isStillValid) {
      setCustomerName(savedName);
      setCustomerMobile(savedMobile);
      setIsRegistered(true);
      setShowRegisterModal(false);
    } else {
      localStorage.removeItem(keys.name);
      localStorage.removeItem(keys.mobile);
      localStorage.removeItem(keys.time);
      setCustomerName("");
      setCustomerMobile("");
      setIsRegistered(false);
      setShowRegisterModal(true);
    }

    // Load persisted active order for THIS table only
    const savedActiveOrder = freshParam === "1" ? null : localStorage.getItem(keys.order);
    if (savedActiveOrder) {
      try {
        setActiveOrder(JSON.parse(savedActiveOrder));
      } catch (e) {
        console.error("Failed to parse persisted active order", e);
        localStorage.removeItem(keys.order);
        setActiveOrder(null);
      }
    } else {
      setActiveOrder(null);
    }

    // Load persisted cart for THIS table only
    const savedCart = freshParam === "1" ? null : localStorage.getItem(keys.cart);
    if (savedCart) {
      try {
        setCart(JSON.parse(savedCart));
      } catch (e) {
        console.error("Failed to parse persisted cart", e);
        localStorage.removeItem(keys.cart);
        setCart([]);
      }
    } else {
      setCart([]);
    }

    // Load list of tables opened on this waiter tablet
    try {
      const list = JSON.parse(localStorage.getItem("humtum_tablet_tables") || "[]");
      setRecentTabletTables(Array.isArray(list) ? list : []);
    } catch {
      setRecentTabletTables([]);
    }

    loadedScopeRef.current = scope;
  }, [tableParam, floor, searchParams]);

  // Persist activeOrder changes strictly for the currently loaded table
  useEffect(() => {
    if (loadedScopeRef.current !== storageScope) return;
    const keys = scopeKeys(storageScope);
    if (activeOrder) {
      try {
        localStorage.setItem(keys.order, JSON.stringify(activeOrder));
      } catch (e) {
        console.error("Failed to persist active order", e);
      }
    } else {
      localStorage.removeItem(keys.order);
    }
  }, [activeOrder, storageScope]);

  // Persist cart changes strictly for the currently loaded table
  useEffect(() => {
    if (loadedScopeRef.current !== storageScope) return;
    const keys = scopeKeys(storageScope);
    try {
      localStorage.setItem(keys.cart, JSON.stringify(cart));
    } catch (e) {
      console.error("Failed to persist cart", e);
    }
  }, [cart, storageScope]);

  // Fetch Menu Items from Server
  const fetchMenu = async () => {
    try {
      const res = await fetch(`/api/menu?floor=${floor}&t=${Date.now()}`, { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        const fetchedItems = (data.menuItems || []).filter(
          (item) => !(item.name && item.name.toUpperCase() === "CLR")
        );
        setMenuItems(fetchedItems);
        setFoodCategories(data.foodCategories || data.menuCategories || []);
        setDrinkCategories(data.drinkCategories || data.inventoryCategories || []);
        setInventoryCategories(data.drinkCategories || data.inventoryCategories || []);
        setMenuCategories(data.foodCategories || data.menuCategories || []);
        if (Array.isArray(data.waiters)) {
          setWaiters(data.waiters);
        }

        // Sanitize cart: remove out of stock items or adjust quantities dynamically
        setCart((prevCart) => {
          if (!prevCart || prevCart.length === 0) return prevCart;
          
          let cartChanged = false;
          const validCart = prevCart.map((cartItem) => {
            const menuItem = fetchedItems.find((m) => m._id === cartItem.menuItemId);
            if (!menuItem) {
              // Item is out of stock / removed from menu
              cartChanged = true;
              return null;
            }
            if (menuItem.menuSection === "bar" && menuItem.trackStock !== false && typeof menuItem.stock === "number") {
              if (cartItem.quantity > menuItem.stock) {
                cartChanged = true;
                if (menuItem.stock <= 0) {
                  return null;
                }
                return { ...cartItem, quantity: menuItem.stock };
              }
            }
            return cartItem;
          }).filter(Boolean);

          if (cartChanged) {
            syncCartToServer(validCart);
          }
          return validCart;
        });
      }
    } catch (err) {
      console.error("Failed to load menu:", err);
    } finally {
      setLoadingMenu(false);
    }
  };

  useEffect(() => {
    fetchMenu();
  }, [floor]);

  // Fetch Table Status and Active Orders from Server
  const fetchTableAndOrderStatus = async () => {
    if (!tableNumber) return;
    try {
      const res = await fetch(`/api/pos/table-status?table=${tableNumber}&floor=${encodeURIComponent(floor || "club")}`, { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        const prevStatus = prevTableStatusRef.current;
        const newStatus = data.table.status;
        setTableStatus(newStatus);
        prevTableStatusRef.current = newStatus;

        if (newStatus === "busy") {
          const remoteDev = data.table.deviceId || "";
          setServerDeviceId(remoteDev);
          setServerTableWaiter(data.table.waiterName || "");
          if (data.table.customerName || data.table.customerMobile) {
            setServerGuest({
              name: data.table.customerName || "Table Guest",
              mobile: data.table.customerMobile || ""
            });
          } else {
            setServerGuest(null);
          }
          if (data.table.waiterName && !waiterName) {
            setWaiterName(data.table.waiterName);
          }
          const myDev = deviceId || (typeof window !== "undefined" ? localStorage.getItem("humtum_device_id") : "") || "";
          const myWaiter = String(waiterAuth?.name || waiterName || "").trim().toLowerCase();
          const remoteWaiter = String(data.table.waiterName || "").trim().toLowerCase();
          const isSameDevice = !!(remoteDev && myDev && remoteDev === myDev);
          const isSameWaiter = !!(myWaiter && remoteWaiter && myWaiter === remoteWaiter && (!remoteDev || remoteDev === myDev));

          if (remoteDev && myDev && remoteDev !== myDev) {
            setIsRegistered(false);
          } else if (isSameDevice || isSameWaiter) {
            setIsRegistered(true);
            if (data.table.customerMobile && data.table.customerMobile !== customerMobile) {
              setCustomerMobile(data.table.customerMobile);
              try { localStorage.setItem(scopeKeys(storageScope).mobile, data.table.customerMobile); } catch {}
            }
            if (data.table.customerName && data.table.customerName !== customerName) {
              setCustomerName(data.table.customerName);
              try { localStorage.setItem(scopeKeys(storageScope).name, data.table.customerName); } catch {}
            }
          } else if (customerMobile && data.table.customerMobile === customerMobile) {
            setIsRegistered(true);
          } else if (customerMobile && data.table.customerMobile && data.table.customerMobile !== customerMobile) {
            setIsRegistered(false);
          }
        } else {
          setServerDeviceId("");
          setServerTableWaiter("");
          const keys = scopeKeys(storageScope);
          const regTime = parseInt(localStorage.getItem(keys.time) || "0", 10);
          const hasStaleGuest = !!(regTime && Date.now() - regTime > 30000);
          if (prevStatus === "busy" || hasStaleGuest || localStorage.getItem(keys.order)) {
            // Table is idle on POS — previous bill was printed/cleared; prompt Name & Mobile for new table session
            localStorage.removeItem(keys.order);
            localStorage.removeItem(keys.cart);
            localStorage.removeItem(keys.name);
            localStorage.removeItem(keys.mobile);
            localStorage.removeItem(keys.time);
            localStorage.removeItem(keys.waiter);
            setActiveOrder(null);
            setCart([]);
            setCustomerName("");
            setCustomerMobile("");
            setServerGuest(null);
            setIsRegistered(false);
            setShowRegisterModal(true);
          } else {
            setServerGuest(null);
          }
        }
        // If newStatus === "idle" and prevStatus was already "idle", do NOT touch the cart.
        // Customer may be browsing/adding items before placing first order.

        if (data.activeOrder) {
          setActiveOrder(data.activeOrder);
        } else {
          setActiveOrder(null);
        }
      }
    } catch (err) {
      console.error("Failed to load table status:", err);
    } finally {
      setLoadingStatus(false);
    }
  };

  // Socket.IO integration for live updates without refresh (supports 1 or multiple comma-separated POS URLs)
  useEffect(() => {
    const urls = POS_SOCKET_URLS.length > 0
      ? POS_SOCKET_URLS
      : (typeof window !== "undefined" ? [window.location.origin] : []);
    const sockets = urls.map((url) => {
      const socket = io(url, {
        transports: ["websocket", "polling"]
      });

      socket.on("connect", () => {
        console.log("Connected to POS Socket.IO:", url);
        if (tableNumber) {
          socket.emit("join-table", tableNumber);
        }
      });

      socket.on("REFRESH_MENU", () => {
        console.log("REFRESH_MENU received, updating menu...");
        fetchMenu();
      });

      socket.on("INVENTORY_UPDATED", () => {
        console.log("INVENTORY_UPDATED received, updating menu...");
        fetchMenu();
      });

      socket.on("TABLE_SESSION_UPDATED", () => {
        console.log("TABLE_SESSION_UPDATED received, updating status...");
        if (tableNumber) {
          fetchTableAndOrderStatus();
        }
        const wName = waiterAuth?.name || waiterName;
        if (wName) fetchWaiterKots(wName, true);
      });

      socket.on("TABLE_UPDATED", () => {
        console.log("TABLE_UPDATED received, updating status...");
        if (tableNumber) {
          fetchTableAndOrderStatus();
        }
      });

      socket.on("ORDER_COMPLETED", (payload) => {
        // Only clear if event matches THIS table/floor (never wipe other tables on waiter tablet)
        if (payload?.tableNo && tableNumber && Number(payload.tableNo) !== Number(tableNumber)) return;
        if (payload?.floor && payload.floor.toLowerCase() !== floor) return;
        console.log("ORDER_COMPLETED received for current table, refreshing status...");
        if (tableNumber) {
          fetchTableAndOrderStatus();
        }
        if (waiterAuth?.name) fetchWaiterKots(waiterAuth.name);
      });

      socket.on("KOT_PREPARED", (payload) => {
        const myName = String(waiterAuth?.name || waiterName || "").trim().toLowerCase();
        const kotWaiter = String(payload?.waiterName || "").trim().toLowerCase();
        if (myName && kotWaiter === myName) {
          playWaiterChime();
          setPreparedPopup(payload);
        }
        if (myName) fetchWaiterKots(myName);
      });

      socket.on("KOT_STATUS_UPDATED", () => {
        if (waiterAuth?.name) fetchWaiterKots(waiterAuth.name);
      });

      socket.on("KOT_UPDATED", () => {
        if (tableNumber) fetchTableAndOrderStatus();
        const wName = waiterAuth?.name || waiterName;
        if (wName) fetchWaiterKots(wName, true);
      });

      socket.on("KOT_PRINTED", () => {
        if (tableNumber) fetchTableAndOrderStatus();
        const wName = waiterAuth?.name || waiterName;
        if (wName) fetchWaiterKots(wName, true);
      });

      socket.on("KOT_DELETED", (payload) => {
        if (payload?.kotId) {
          setWaiterKots(prev => prev.filter(k => String(k._id) !== String(payload.kotId)));
        }
        if (tableNumber) fetchTableAndOrderStatus();
        const wName = waiterAuth?.name || waiterName;
        if (wName) fetchWaiterKots(wName, true);
      });

      socket.on("NEW_KOT", () => {
        const wName = waiterAuth?.name || waiterName;
        if (wName) fetchWaiterKots(wName, true);
      });

      return socket;
    });

    return () => {
      sockets.forEach((s) => s.disconnect());
    };
  }, [tableNumber, customerMobile, floor, waiterAuth?.name, waiterName]);

  useEffect(() => {
    fetchMenu();
    if (tableNumber) {
      fetchTableAndOrderStatus();
    }

    // Poll table status every 10 minutes as a backup in case WebSocket disconnects
    let statusInterval;
    if (tableNumber) {
      statusInterval = setInterval(() => {
        fetchTableAndOrderStatus();
      }, 600000);
    }

    // Poll menu every 10 minutes as a backup in case WebSocket disconnects
    const menuInterval = setInterval(() => {
      fetchMenu();
    }, 600000);

    return () => {
      if (statusInterval) clearInterval(statusInterval);
      clearInterval(menuInterval);
    };
  }, [tableNumber, customerMobile]);

  // Sync Cart items to MongoDB Server when cart changes (Real-time admin sync with 600ms debounce)
  const syncTimerRef = useRef(null);
  const syncCartToServer = (updatedCart) => {
    if (!tableNumber) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(async () => {
      try {
        await fetch("/api/pos/cart-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tableNumber,
            floor: floor || "club",
            customerName: customerName || undefined,
            customerMobile: customerMobile || undefined,
            waiterName: waiterName || undefined,
            activeCart: updatedCart
          })
        });
      } catch (err) {
        console.error("Failed to sync cart:", err);
      }
    }, 600);
  };

  // Add Item to Cart
  const handleAddToCart = (item) => {
    if (tableNumber && tableStatus === "busy" && !isRegistered) {
      return;
    }
    if (!isRegistered) {
      setPendingItemToAdd(item);
      setShowRegisterModal(true);
      return;
    }

    // Check stock limit for drinks
    const menuItem = menuItems.find((m) => m._id === item._id);
    if (menuItem && menuItem.menuSection === "bar" && menuItem.trackStock !== false && typeof menuItem.stock === "number") {
      const existing = cart.find((c) => c.menuItemId === item._id);
      const currentQty = existing ? existing.quantity : 0;
      if (currentQty + 1 > menuItem.stock) {
        alert(`Only ${menuItem.stock} quantity available for ${menuItem.name}.`);
        return;
      }
    }

    setCart((prevCart) => {
      const existing = prevCart.find((c) => c.menuItemId === item._id);
      let newCart;
      if (existing) {
        newCart = prevCart.map((c) =>
          c.menuItemId === item._id ? { ...c, quantity: c.quantity + 1 } : c
        );
      } else {
        const itemPrice = typeof item.price === "number" ? item.price : parseFloat(item.price.toString().replace(/[^0-9.]/g, "")) || 0;
        newCart = [
          ...prevCart,
          {
            menuItemId: item._id,
            name: item.name,
            price: itemPrice,
            quantity: 1,
            category: item.category,
            menuSection: item.menuSection || (menuItem ? menuItem.menuSection : "kitchen")
          }
        ];
      }
      syncCartToServer(newCart);
      return newCart;
    });
  };

  // Decrease quantity in Cart
  const handleRemoveFromCart = (item) => {
    setCart((prevCart) => {
      const existing = prevCart.find((c) => c.menuItemId === item._id);
      let newCart;
      if (existing && existing.quantity > 1) {
        newCart = prevCart.map((c) =>
          c.menuItemId === item._id ? { ...c, quantity: c.quantity - 1 } : c
        );
      } else {
        newCart = prevCart.filter((c) => c.menuItemId !== item._id);
      }
      syncCartToServer(newCart);
      return newCart;
    });
  };

  const getCartItemQuantity = (itemId) => {
    const found = cart.find((c) => c.menuItemId === itemId);
    return found ? found.quantity : 0;
  };

  // Register Customer Profile Details (Check-In Table Session)
  const handleRegister = (e) => {
    if (e) e.preventDefault();
    const newErrors = {};
    if (!customerName || customerName.trim().length < 2) {
      newErrors.name = "Enter a valid Name (minimum 2 characters)";
    }
    if (!customerMobile || !/^\d{10}$/.test(customerMobile.trim())) {
      newErrors.mobile = "Enter a valid 10-digit Mobile Number";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    const trimmedName = customerName.trim();
    const trimmedMobile = customerMobile.trim();
    const keys = scopeKeys(storageScope);

    // Save strictly to THIS floor + table's localStorage keys so switching tables never overwrites other tables
    localStorage.setItem(keys.name, trimmedName);
    localStorage.setItem(keys.mobile, trimmedMobile);
    localStorage.setItem(keys.time, Date.now().toString());
    if (waiterName) {
      localStorage.setItem(keys.waiter, waiterName);
      localStorage.setItem("humtum_device_waiter", waiterName);
    }
    if (tableNumber) {
      try {
        const prevList = JSON.parse(localStorage.getItem("humtum_tablet_tables") || "[]");
        const nextEntry = { tableNumber, floor, customerName: trimmedName, waiterName };
        const filtered = (Array.isArray(prevList) ? prevList : []).filter(
          t => !(Number(t.tableNumber) === Number(tableNumber) && (t.floor || "club") === floor)
        );
        const updated = [nextEntry, ...filtered].slice(0, 12);
        localStorage.setItem("humtum_tablet_tables", JSON.stringify(updated));
        setRecentTabletTables(updated);
      } catch {}
    }
    setIsRegistered(true);
    setErrors({});
    setShowRegisterModal(false);

    // Store customer details in CRM and Database immediately (no matter if order is placed or not)
    fetch("/api/pos/register-customer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tableNumber,
        floor: floor || "club",
        customerName: trimmedName,
        customerMobile: trimmedMobile,
        waiterName: waiterName || "",
        deviceId: deviceId || (typeof window !== "undefined" ? localStorage.getItem("humtum_device_id") : "") || ""
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          console.log("[Register Customer] Successfully registered customer in CRM and Database");
          fetchTableAndOrderStatus();
        } else {
          console.error("[Register Customer] Failed to register:", data.error);
        }
      })
      .catch(err => {
        console.error("[Register Customer] Network/Registration error:", err);
      });
    
    if (pendingItemToAdd) {
      const item = pendingItemToAdd;
      setPendingItemToAdd(null);

      // Check stock limit for drinks in register auto-add
      const menuItem = menuItems.find((m) => m._id === item._id);
      if (menuItem && menuItem.menuSection === "bar" && menuItem.trackStock !== false && typeof menuItem.stock === "number") {
        const existing = cart.find((c) => c.menuItemId === item._id);
        const currentQty = existing ? existing.quantity : 0;
        if (currentQty + 1 > menuItem.stock) {
          alert(`Only ${menuItem.stock} quantity available for ${menuItem.name}.`);
          return;
        }
      }

      setCart((prevCart) => {
        const existing = prevCart.find((c) => c.menuItemId === item._id);
        let newCart;
        if (existing) {
          newCart = prevCart.map((c) =>
            c.menuItemId === item._id ? { ...c, quantity: c.quantity + 1 } : c
          );
        } else {
          const itemPrice = typeof item.price === "number" ? item.price : parseFloat(item.price.toString().replace(/[^0-9.]/g, "")) || 0;
          newCart = [
            ...prevCart,
            {
              menuItemId: item._id,
              name: item.name,
              price: itemPrice,
              quantity: 1,
              category: item.category,
              menuSection: item.menuSection || (menuItem ? menuItem.menuSection : "kitchen")
            }
          ];
        }
        syncCartToServer(newCart);
        return newCart;
      });
    } else {
      // Sync cart with credentials
      syncCartToServer(cart);
    }
  };

  // Submit Order / Place KOT on POS System
  const handlePlaceOrder = async () => {
    if (!isRegistered) {
      setShowRegisterModal(true);
      return;
    }

    if (cart.length === 0) return;

    setPlacingOrder(true);
    setErrorMsg("");

    try {
      const res = await fetch("/api/pos/place-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tableNumber,
          customerName,
          customerMobile,
          waiterName: waiterName || "",
          floor,
          deviceId,
          items: cart
        })
      });
      
      const data = await res.json();
      if (data.success) {
        setCart([]); // Clear cart locally
        setOrderSuccess(true);
        fetchTableAndOrderStatus();
        
        // Hide success message after 4 seconds
        setTimeout(() => {
          setOrderSuccess(false);
          setActiveTab("history");
        }, 3000);
      } else {
        setErrorMsg(data.error || "Failed to submit order. Please try again.");
      }
    } catch (err) {
      console.error("Order submission failed:", err);
      setErrorMsg("Network error. Please try again.");
    } finally {
      setPlacingOrder(false);
    }
  };

  // Calculate items sum
  const cartItemsCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotalAmount = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const isLockedByOtherDevice = Boolean(
    tableNumber &&
    tableStatus === "busy" &&
    (!isRegistered || (serverDeviceId && deviceId && serverDeviceId !== deviceId))
  );
  const isDifferentCustomer = isLockedByOtherDevice;

  // Get categories from settings or fall back to unique categories from menuItems
  const availableCategoriesForTab = (() => {
    let cats = [];
    if (activeTab === "kitchen") {
      if (foodCategories && foodCategories.length > 0) {
        cats = foodCategories;
      } else if (menuCategories && menuCategories.length > 0) {
        cats = Array.from(new Set(menuCategories.map(c => c.trim()).filter(Boolean)));
      } else {
        cats = Array.from(
          new Set(
            menuItems
              .filter(item => item.menuSection === "kitchen")
              .map(item => item.category)
          )
        ).filter(Boolean);
      }
    } else {
      if (drinkCategories && drinkCategories.length > 0) {
        cats = drinkCategories;
      } else if (inventoryCategories && inventoryCategories.length > 0) {
        cats = Array.from(new Set(inventoryCategories.map(c => c.trim()).filter(Boolean)));
      } else {
        cats = Array.from(
          new Set(
            menuItems
              .filter(item => item.menuSection === "bar")
              .map(item => item.category)
          )
        ).filter(Boolean);
      }
    }
    return ["All", ...cats];
  })();

  // Ensure selectedSubCategory remains valid if categories change
  useEffect(() => {
    if (availableCategoriesForTab.length > 0) {
      const lowerCats = availableCategoriesForTab.map(c => c.toLowerCase().trim());
      if (selectedSubCategory !== "all" && !lowerCats.includes(selectedSubCategory.toLowerCase().trim())) {
        setSelectedSubCategory("all");
      }
    }
  }, [availableCategoriesForTab, selectedSubCategory]);

  // Filter menu items by active tab and sub-category (when searching, show both Food & Drinks)
  const displayedItems = menuItems.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    const isSearching = q.length > 0;

    // 1. Tab check (bypassed when searching so Food & Drinks both appear)
    const matchesTab = isSearching
      ? (item.menuSection === "kitchen" || item.menuSection === "bar")
      : (activeTab === "kitchen"
          ? item.menuSection === "kitchen"
          : item.menuSection === "bar");
        
    // 2. Subcategory check (POS category, bypassed when searching)
    const matchesSubCategory = isSearching ||
      selectedSubCategory.toLowerCase().trim() === "all" ||
      (item.category && selectedSubCategory && item.category.toLowerCase().trim() === selectedSubCategory.toLowerCase().trim());

    // 3. Search query check (name, description, or POS shortcut)
    const matchesSearch = !q ||
      item.name.toLowerCase().includes(q) ||
      (item.desc && item.desc.toLowerCase().includes(q)) ||
      (item.shortcut && item.shortcut.toLowerCase().includes(q));

    // 4. Diet / Alcohol check (bypassed when searching so all matching food & drinks show)
    let matchesDiet = true;
    if (!isSearching && dietFilter !== "all") {
      if (dietFilter === "veg") {
        matchesDiet = item.badge === "Veg";
      } else if (dietFilter === "non-veg") {
        matchesDiet = item.badge === "Non-Veg";
      } else if (dietFilter === "alcoholic") {
        matchesDiet = item.badge === "Alcoholic";
      } else if (dietFilter === "non-alcoholic") {
        matchesDiet = item.badge === "Non-Alcoholic";
      }
    }

    return matchesTab && matchesSubCategory && matchesSearch && matchesDiet;
  }).sort((a, b) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return 0;
    const aExact = (a.shortcut || "").toLowerCase() === q ? 1 : 0;
    const bExact = (b.shortcut || "").toLowerCase() === q ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    const aStarts = (a.shortcut || "").toLowerCase().startsWith(q) ? 1 : 0;
    const bStarts = (b.shortcut || "").toLowerCase().startsWith(q) ? 1 : 0;
    return bStarts - aStarts;
  });

  const isVegItem = (item) => {
    if (item.menuSection === "bar") {
      return item.badge === "Non-Alcoholic";
    }
    return item.badge === "Veg" || (item.tag && item.tag.toLowerCase().includes("veg") && !item.tag.toLowerCase().includes("non"));
  };

  // Waiter Login Gate — require waiter credentials before accessing the menu
  if (!authChecked) {
    return (
      <div style={{ minHeight: "100vh", background: "#0b0f19", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontFamily: "system-ui, sans-serif" }}>
        Loading...
      </div>
    );
  }

  if (!waiterAuth) {
    return (
      <div style={{ minHeight: "100vh", background: "linear-gradient(135deg, #0b0f19 0%, #111827 100%)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "system-ui, sans-serif" }}>
        <div style={{ width: "100%", maxWidth: 380, background: "rgba(17, 24, 39, 0.95)", border: "1px solid rgba(245, 158, 11, 0.35)", borderRadius: 16, padding: 28, boxShadow: "0 20px 50px rgba(0,0,0,0.5)", color: "#fff" }}>
          <div style={{ textAlign: "center", marginBottom: 22 }}>
            <img src="/logo.png" alt="CLUB 17" style={{ width: 64, height: 64, objectFit: "contain", margin: "0 auto 10px", display: "block" }} />
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900, letterSpacing: 1, color: "#F59E0B" }}>CLUB 17</h1>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "#94A3B8" }}>Waiter Login — Sign in to take orders</p>
          </div>
          <form onSubmit={handleWaiterLogin} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>Username *</label>
              <input
                type="text"
                value={loginUsername}
                onChange={e => setLoginUsername(e.target.value)}
                placeholder="Enter waiter username"
                autoComplete="username"
                required
                style={{ width: "100%", padding: "11px 12px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.16)", background: "#0f172a", color: "#fff", fontSize: 14, boxSizing: "border-box" }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>Password *</label>
              <input
                type="password"
                value={loginPassword}
                onChange={e => setLoginPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete="current-password"
                required
                style={{ width: "100%", padding: "11px 12px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.16)", background: "#0f172a", color: "#fff", fontSize: 14, boxSizing: "border-box" }}
              />
            </div>
            {loginError && (
              <div style={{ background: "rgba(239,68,68,0.15)", border: "1px solid rgba(239,68,68,0.4)", color: "#fca5a5", padding: "8px 10px", borderRadius: 8, fontSize: 12.5, fontWeight: 600 }}>
                {loginError}
              </div>
            )}
            <button
              type="submit"
              disabled={loginBusy}
              style={{ marginTop: 4, width: "100%", padding: "12px", borderRadius: 10, border: "none", background: "linear-gradient(135deg, #f59e0b, #d97706)", color: "#111827", fontSize: 14, fontWeight: 800, cursor: "pointer" }}
            >
              {loginBusy ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.root} className="menu-root">
      {/* Dynamic Styling Overrides for Mobile Simulator layout */}
      <style>{`
        body {
          background-color: #f7f6f2 !important;
          color: #333333 !important;
        }
        .menu-root {
          width: 100% !important;
          max-width: 100vw !important;
          overflow-x: hidden !important;
          box-sizing: border-box !important;
        }
        .menu-main, .menu-header {
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }
        .menu-search-input::placeholder {
          color: #999999;
        }
        .active-tab-nav {
          color: #C9A84C !important;
          font-weight: bold !important;
        }
        .active-tab-nav svg {
          stroke: #C9A84C !important;
        }

        /* Top Header Green Theme overrides for all screens */
        .menu-header {
          background-color: var(--bg0) !important;
          border-bottom: 1px solid rgba(201, 168, 76, 0.15) !important;
        }
        .brand-title {
          color: var(--tc) !important;
        }
        .brand-subtitle {
          color: var(--g1) !important;
        }
        .table-badge {
          background-color: var(--bg2) !important;
          border-color: rgba(201, 168, 76, 0.25) !important;
        }
        .table-label {
          color: var(--tc3) !important;
        }
        .table-num-val {
          color: var(--g1) !important;
        }

        /* Responsive Overrides (Mobile-First approach) */
        @media (min-width: 501px) {
          .menu-root {
            max-width: 100% !important;
            border-left: none !important;
            border-right: none !important;
          }
          .menu-main {
            padding: 24px 32px !important;
          }
          .menu-header {
            padding: 20px 32px !important;
          }
          .menu-bottom-nav {
            max-width: 100% !important;
            justify-content: center !important;
            gap: 60px !important;
            border-top: 1px solid #eeeeee !important;
          }
          .menu-floating-cart {
            max-width: 500px !important;
            left: 50% !important;
            transform: translateX(-50%) !important;
          }
          .menu-list {
            display: grid !important;
            grid-template-columns: repeat(2, 1fr) !important;
            gap: 16px !important;
          }
          .cart-grid {
            display: grid !important;
            grid-template-columns: 1.2fr 1fr !important;
            gap: 24px !important;
            align-items: start !important;
          }
          .history-grid {
            display: grid !important;
            grid-template-columns: 1.2fr 1fr !important;
            gap: 24px !important;
            align-items: start !important;
          }
          .menu-modal-backdrop {
            align-items: center !important;
          }
          .menu-modal-content {
            border-radius: 16px !important;
            max-width: 480px !important;
            padding: 24px !important;
            animation: modalFadeIn 0.3s ease-out !important;
          }
        }

        @media (min-width: 1024px) {
          .menu-main {
            padding: 32px 80px !important;
          }
          .menu-header {
            padding: 24px 80px !important;
          }
          .menu-list {
            grid-template-columns: repeat(3, 1fr) !important;
            gap: 20px !important;
          }
        }

        @media (min-width: 1440px) {
          .menu-main {
            padding: 40px 140px !important;
          }
          .menu-header {
            padding: 28px 140px !important;
          }
          .menu-list {
            grid-template-columns: repeat(4, 1fr) !important;
            gap: 24px !important;
          }
        }

        @keyframes modalFadeIn {
          from {
            opacity: 0;
            transform: scale(0.95);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
      `}</style>

      {/* HEADER SECTION */}
      <header style={styles.header} className="menu-header">
        <div style={styles.headerTop}>
          <div style={styles.restaurantInfo}>
            <img src="/logo.png" alt="Logo" style={{ width: "38px", height: "38px", borderRadius: "50%", objectFit: "contain", background: "none" }} />
            <div>
              <h1 style={styles.brandTitle} className="brand-title">
                {floor === 'maaistaa' ? 'MAAISTAA' : floor === 'rooftop' ? 'ROOFTOP 17' : 'CLUB 17'}
              </h1>
              <p style={styles.brandSubtitle} className="brand-subtitle">
                {floor === 'maaistaa' ? 'FINE DINING & RESTAURANT' : floor === 'rooftop' ? 'OPEN AIR & SKY DECK' : 'LOUNGE & BAR'}
              </p>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setShowRegisterModal(true)}
              style={{
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.2)",
                color: "#fff",
                borderRadius: 8,
                padding: "5px 9px",
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                maxWidth: 96,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
              title="Change customer name & phone for this table"
            >
              {isRegistered && customerName ? customerName.split(" ")[0] : "Guest"} ✎
            </button>
            <div style={styles.tableBadge} className="table-badge">
              <span style={styles.tableLabel} className="table-label">{floor.toUpperCase()}</span>
              <span style={styles.tableNumVal} className="table-num-val">TABLE {tableNumber || "—"}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowStaffMenu(s => !s)}
              aria-label="Staff menu"
              style={{
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.22)",
                color: "#fff",
                borderRadius: 8,
                width: 34,
                height: 34,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                fontSize: 18,
                fontWeight: 800,
                flexShrink: 0
              }}
            >
              ☰
            </button>
          </div>
        </div>

        {/* Multi-Table Switcher & Add Table Bar for Waiter Tablets */}
        <div style={{ display: "flex", gap: 6, overflowX: "auto", padding: "6px 0 2px", scrollbarWidth: "none", alignItems: "center" }}>
          <button
            type="button"
            onClick={() => {
              setNewTableFloor(floor);
              setNewTableInput("");
              setAddTableError("");
              setShowAddTableModal(true);
            }}
            style={{
              flexShrink: 0,
              padding: "4px 10px",
              borderRadius: 16,
              fontSize: 11,
              fontWeight: 900,
              border: "1.5px solid #f59e0b",
              background: "#f59e0b",
              color: "#000",
              cursor: "pointer"
            }}
          >
            + Add Table
          </button>
          {recentTabletTables.map(rt => {
            const rtFloor = rt.floor || "club";
            const isCur = Number(rt.tableNumber) === Number(tableNumber) && rtFloor === floor;
            return (
              <div
                key={`${rtFloor}_${rt.tableNumber}`}
                style={{
                  flexShrink: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "3px 8px 3px 10px",
                  borderRadius: 16,
                  fontSize: 11,
                  fontWeight: 800,
                  border: isCur ? "1.5px solid #f59e0b" : "1px solid rgba(255,255,255,0.18)",
                  background: isCur ? "rgba(245,158,11,0.18)" : "rgba(255,255,255,0.05)",
                  color: isCur ? "#fbbf24" : "#cbd5e1"
                }}
              >
                <button
                  type="button"
                  onClick={() => router.push(`/menu?table=${rt.tableNumber}&floor=${encodeURIComponent(rtFloor)}`)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "inherit",
                    fontSize: "inherit",
                    fontWeight: "inherit",
                    padding: 0,
                    cursor: "pointer"
                  }}
                >
                  {rtFloor.toUpperCase()} T{rt.tableNumber} · {rt.customerName?.split(" ")[0] || "Guest"}
                </button>
                {recentTabletTables.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const filtered = recentTabletTables.filter(
                        x => !(Number(x.tableNumber) === Number(rt.tableNumber) && (x.floor || "club") === rtFloor)
                      );
                      setRecentTabletTables(filtered);
                      try { localStorage.setItem("humtum_tablet_tables", JSON.stringify(filtered)); } catch {}
                    }}
                    title="Remove table from quick bar"
                    style={{
                      background: "none",
                      border: "none",
                      color: "#94a3b8",
                      fontSize: 13,
                      lineHeight: 1,
                      padding: "0 2px",
                      cursor: "pointer"
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
        
        {/* Real-time occupied table strict lock */}
        {isLockedByOtherDevice && (
          <div style={{
            ...styles.occupiedBanner,
            backgroundColor: "#7f1d1d",
            borderColor: "#ef4444",
            color: "#fecaca",
            fontWeight: 700
          }}>
            <span>
              🔒 Table {tableNumber} is busy{serverTableWaiter ? ` (Waiter: ${serverTableWaiter})` : ""}. Locked — cannot be opened or ordered from another device.
            </span>
          </div>
        )}
      </header>

      {/* MAIN CONTAINER */}
      <main style={styles.main} className="menu-main">
        {/* TABS 1: KITCHEN AND BAR MENUS */}
        {(activeTab === "kitchen" || activeTab === "bar") && (
          <div>
            {/* Search Bar */}
            <div style={styles.searchContainer}>
              <div style={styles.searchWrapper}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#666666" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8"></circle>
                  <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                </svg>
                <input
                  type="text"
                  placeholder="Search dishes, drinks, or shortcut..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={styles.searchInput}
                  className="menu-search-input"
                />
              </div>
            </div>

            {/* Category Pills (Dynamically loaded from POS categories for active tab) */}
            {availableCategoriesForTab.length > 0 && (
              <div style={styles.pillsContainer}>
                {availableCategoriesForTab.map(cat => (
                  <button
                    key={cat}
                    onClick={() => setSelectedSubCategory(cat)}
                    style={selectedSubCategory && cat && selectedSubCategory.toLowerCase().trim() === cat.toLowerCase().trim() ? styles.activePill : styles.pill}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {/* Diet/Alcohol Filter Pills */}
            <div style={styles.dietFilterContainer}>
              {activeTab === "kitchen" ? (
                <>
                  <button
                    onClick={() => setDietFilter("all")}
                    style={dietFilter === "all" ? styles.activeDietPill : styles.dietPill}
                  >
                    All Types
                  </button>
                  <button
                    onClick={() => setDietFilter("veg")}
                    style={dietFilter === "veg" ? { ...styles.activeDietPill, borderColor: "#28a745", color: "#28a745" } : styles.dietPillVeg}
                  >
                    🟢 Veg
                  </button>
                  <button
                    onClick={() => setDietFilter("non-veg")}
                    style={dietFilter === "non-veg" ? { ...styles.activeDietPill, borderColor: "#dc3545", color: "#dc3545" } : styles.dietPillNonVeg}
                  >
                    🔴 Non-Veg
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => setDietFilter("all")}
                    style={dietFilter === "all" ? styles.activeDietPill : styles.dietPill}
                  >
                    All Drinks
                  </button>
                  <button
                    onClick={() => setDietFilter("non-alcoholic")}
                    style={dietFilter === "non-alcoholic" ? { ...styles.activeDietPill, borderColor: "#28a745", color: "#28a745" } : styles.dietPillVeg}
                  >
                    🟢 Non-Alcoholic
                  </button>
                  <button
                    onClick={() => setDietFilter("alcoholic")}
                    style={dietFilter === "alcoholic" ? { ...styles.activeDietPill, borderColor: "#dc3545", color: "#dc3545" } : styles.dietPillNonVeg}
                  >
                    🔴 Alcoholic
                  </button>
                </>
              )}
            </div>

            {/* Alcohol classification legend */}
            {activeTab === "bar" && (
              <div style={styles.legendContainer}>
                <div style={styles.legendItem}>
                  <div style={styles.legendVegIndicator}>
                    <span style={{
                      width: "8px",
                      height: "8px",
                      borderRadius: "50%",
                      backgroundColor: "#28a745",
                      display: "inline-block"
                    }} />
                  </div>
                  <span style={styles.legendText}>Non-Alcoholic</span>
                </div>
                <div style={styles.legendItem}>
                  <div style={styles.legendVegIndicator}>
                    <span style={{
                      width: "8px",
                      height: "8px",
                      borderRadius: "50%",
                      backgroundColor: "#dc3545",
                      display: "inline-block"
                    }} />
                  </div>
                  <span style={styles.legendText}>Alcoholic</span>
                </div>
              </div>
            )}

            {/* Menu Items List */}
            {loadingMenu ? (
              <div style={styles.loadingWrapper}>
                <div style={styles.spinner}></div>
                <p style={styles.loadingText}>Fetching delicious selections...</p>
              </div>
            ) : displayedItems.length === 0 ? (
              <div style={styles.emptyWrapper}>
                <p style={styles.emptyText}>No matches found. Try searching something else!</p>
              </div>
            ) : (
              <div style={styles.menuList} className="menu-list">
                {displayedItems.map((item) => {
                  const qty = getCartItemQuantity(item._id);
                  const isVeg = isVegItem(item);
                  return (
                    <div key={item._id} style={styles.menuCard}>
                      <div style={styles.itemMeta}>
                        <div style={styles.vegIndicator}>
                          <span style={{
                            width: "10px",
                            height: "10px",
                            borderRadius: "50%",
                            backgroundColor: isVeg ? "#28a745" : "#dc3545",
                            display: "inline-block"
                          }} />
                        </div>
                        {item.badge && (
                          <span style={{
                            ...styles.itemBadge,
                            backgroundColor: isVeg ? "#e8f5e9" : "#ffebee",
                            color: isVeg ? "#28a745" : "#dc3545"
                          }}>
                            {item.badge}
                          </span>
                        )}
                        <h3 style={styles.itemName}>{item.name}</h3>
                        {formatPrice(item.price) ? <p style={styles.itemPrice}>{formatPrice(item.price)}</p> : null}
                      </div>

                      {/* Quantity Stepper */}
                      <div style={styles.stepperWrapper}>
                        {isDifferentCustomer ? (
                          <span style={{ fontSize: "11px", color: "#999", fontStyle: "italic" }}>Occupied</span>
                        ) : (item.menuSection === "bar" && item.trackStock !== false && item.stock <= 0) ? (
                          <span style={{ fontSize: "12px", color: "#dc3545", fontWeight: "bold" }}>Out of Stock</span>
                        ) : qty > 0 ? (
                          <div style={styles.stepper}>
                            <button onClick={() => handleRemoveFromCart(item)} style={styles.stepperBtn}>-</button>
                            <span style={styles.stepperVal}>{qty}</span>
                            <button onClick={() => handleAddToCart(item)} style={styles.stepperBtn}>+</button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleAddToCart(item)}
                            style={styles.addBtn}
                          >
                            + ADD
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ACTIVE SHOPPING CART */}
        {activeTab === "cart" && (
          <div style={styles.cartTabWrapper}>
            <h2 style={styles.tabHeading}>Your Cart</h2>

            {isDifferentCustomer ? (
              <div style={styles.emptyCartWrapper}>
                <div style={styles.emptyCartIcon}>🔒</div>
                <h3 style={styles.emptyCartText}>Table is occupied</h3>
                <p style={styles.emptyCartDesc}>
                  This table is currently occupied by another guest. Please contact staff if this is a mistake.
                </p>
              </div>
            ) : cart.length === 0 ? (
              <div style={styles.emptyCartWrapper}>
                <div style={styles.emptyCartIcon}>🛒</div>
                <h3 style={styles.emptyCartText}>Your cart is empty</h3>
                <p style={styles.emptyCartDesc}>Browse the menu tabs to select your culinary favorites.</p>
                <button onClick={() => setActiveTab("kitchen")} style={styles.viewMenuBtn}>
                  Browse Kitchen Menu
                </button>
              </div>
            ) : (
              <div className="cart-grid">
                <div className="cart-items-section">
                  {/* Cart Items List */}
                  <div style={styles.cartList}>
                    {cart.map((item) => (
                      <div key={item.menuItemId} style={styles.cartItemRow}>
                        <div style={{ flex: 1 }}>
                          <h4 style={styles.cartItemName}>{item.name}</h4>
                          <span style={styles.cartItemCategory}>{item.category.toUpperCase()}</span>
                        </div>
                        
                        <div style={styles.stepperMini}>
                          <button onClick={() => handleRemoveFromCart({ _id: item.menuItemId })} style={styles.stepperBtnMini}>-</button>
                          <span style={styles.stepperValMini}>{item.quantity}</span>
                          <button onClick={() => handleAddToCart({ _id: item.menuItemId, name: item.name, price: item.price, category: item.category })} style={styles.stepperBtnMini}>+</button>
                        </div>

                        <div style={styles.cartItemPriceCol}>
                          {formatPrice(item.price)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="cart-summary-section">
                  {/* Customer Details Summary */}
                  <div style={styles.summaryCard}>
                    <h3 style={styles.summaryCardHeader}>Customer Details</h3>
                    {isRegistered ? (
                      <div style={styles.customerDetailPill}>
                        <p>👤 <strong>{customerName}</strong></p>
                        <p>📞 <strong>+91 {customerMobile}</strong></p>
                        <p style={{ marginTop: 4, fontSize: 11.5, color: "#fbbf24" }}>🍽️ Server: <strong>{waiterAuth.name}</strong></p>
                      </div>
                    ) : (
                      <form onSubmit={handleRegister} style={styles.registerInlineForm}>
                        <div style={styles.formGroup}>
                          <label style={styles.formLabelText}>Your Full Name *</label>
                          <input
                            type="text"
                            placeholder="First and Last Name"
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            style={styles.formTextInput}
                          />
                          {errors.name && <p style={styles.errorLabel}>{errors.name}</p>}
                        </div>
                        <div style={styles.formGroup}>
                          <label style={styles.formLabelText}>Mobile Number *</label>
                          <input
                            type="tel"
                            maxLength={10}
                            placeholder="10-digit number"
                            value={customerMobile}
                            onChange={(e) => setCustomerMobile(e.target.value.replace(/\D/g, ""))}
                            style={styles.formTextInput}
                          />
                          {errors.mobile && <p style={styles.errorLabel}>{errors.mobile}</p>}
                        </div>
                        <button type="submit" style={styles.saveInfoBtn}>
                          Save Details to Order
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Bill Estimate Summary */}
                  <div style={styles.billDetailsCard}>
                    <h3 style={styles.billDetailsHeader}>Bill Summary</h3>
                    <div style={styles.billRow}>
                      <span>Subtotal</span>
                      <span>{formatPrice(cartTotalAmount)}</span>
                    </div>
                    <div style={styles.billRow}>
                      <span>CGST (2.5%)</span>
                      <span>{formatPrice(cartTotalAmount * 0.025)}</span>
                    </div>
                    <div style={styles.billRow}>
                      <span>SGST (2.5%)</span>
                      <span>{formatPrice(cartTotalAmount * 0.025)}</span>
                    </div>
                    <hr style={styles.billHr} />
                    <div style={styles.totalBillRow}>
                      <span>Grand Total</span>
                      <span>{formatPrice(cartTotalAmount * 1.05)}</span>
                    </div>
                  </div>

                  {/* Submit KOT / Place Order Button */}
                  {errorMsg && <p style={styles.orderError}>{errorMsg}</p>}
                  
                  {tableNumber ? (
                      <button
                        onClick={handlePlaceOrder}
                        style={styles.orderSubmitBtn}
                        disabled={placingOrder}
                      >
                        {placingOrder ? "Sending Order..." : "Order"}
                      </button>
                    ) : (
                      <p style={{ color: '#666', marginTop: '12px', textAlign: 'center' }}>
                        Please visit the restaurant, occupy a table, and then place your order here.
                      </p>
                    )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ORDER HISTORY (Placed KOTs) */}
        {activeTab === "history" && (
          <div style={styles.historyTabWrapper}>
            <h2 style={styles.tabHeading}>Active Order Summary</h2>
            
            {isDifferentCustomer ? (
              <div style={styles.emptyCartWrapper}>
                <div style={styles.emptyCartIcon}>🔒</div>
                <h3 style={styles.emptyCartText}>Table is occupied</h3>
                <p style={styles.emptyCartDesc}>
                  Order details are locked for privacy.
                </p>
              </div>
            ) : !activeOrder ? (
              <div style={styles.emptyCartWrapper}>
                <div style={styles.emptyCartIcon}>🍽️</div>
                <h3 style={styles.emptyCartText}>No placed orders found</h3>
                <p style={styles.emptyCartDesc}>Your active items will appear here once the KOT order is placed.</p>
              </div>
            ) : (
              <div className="history-grid">
                <div className="history-items-section">
                  <div style={styles.orderHeaderCard}>
                    <div style={styles.orderHeaderRow}>
                      <span><strong>Active Dine-In Order</strong></span>
                    </div>
                    <p style={{ margin: "5px 0 0 0", fontSize: "12px", color: "#666" }}>
                      Placed at: {new Date(activeOrder.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>

                  {/* Placed KOT Items List */}
                  <div style={styles.historyCardList}>
                    {activeOrder.items.map((item, idx) => (
                      <div key={idx} style={styles.historyItemRow}>
                        <div style={{ flex: 1 }}>
                          <h4 style={styles.histItemName}>{item.name}</h4>
                        </div>
                        <div style={styles.histItemQty}>
                          Qty: <strong>{item.quantity}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="history-warning-section">
                  <div style={styles.billWarningPill}>
                    * Table is marked as occupied. Please request staff to finalize and print the bill to complete checkout.
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* FLOATING CART SUMMARY PILL (When viewing Menu tabs) */}
      {cartItemsCount > 0 && (activeTab === "kitchen" || activeTab === "bar") && (
        <div style={styles.floatingCart} className="menu-floating-cart" onClick={() => setActiveTab("cart")}>
          <div style={styles.floatingCartInfo}>
            <span style={styles.floatingCartCount}>{cartItemsCount} item{cartItemsCount > 1 ? "s" : ""} selected</span>
            <span style={styles.floatingCartTotal}>{formatPrice(cartTotalAmount)}</span>
          </div>
          <button style={styles.floatingCartBtn}>
            View Cart ➔
          </button>
        </div>
      )}

      {/* STRICT BUSY TABLE LOCK OVERLAY FOR OTHER DEVICES */}
      {isLockedByOtherDevice && !showAddTableModal && (
        <div style={{ ...styles.modalBackdrop, zIndex: 9000 }} className="menu-modal-backdrop">
          <div style={{ ...styles.modalContent, maxWidth: 400, width: "92%", textAlign: "center" }} className="menu-modal-content">
            <div style={{ fontSize: 36, marginBottom: 8 }}>🔒</div>
            <h3 style={{ ...styles.modalTitle, marginBottom: 6 }}>
              Table {tableNumber} ({floor.toUpperCase()}) is Busy
            </h3>
            <p style={{ ...styles.modalDesc, marginBottom: 14 }}>
              This table is currently active{serverTableWaiter ? ` with ${serverTableWaiter}` : ""}{serverGuest?.name ? ` (${serverGuest.name})` : ""} on another device. You cannot open or place orders on a busy table from this device.
            </p>
            <button
              type="button"
              onClick={() => {
                setNewTableFloor(floor);
                setNewTableInput("");
                setAddTableError("");
                setShowAddTableModal(true);
              }}
              style={styles.modalSubmitBtn}
            >
              Open Another Table
            </button>
          </div>
        </div>
      )}

      {/* REGISTER MODAL OVERLAY (Slide up modal) */}
      {showRegisterModal && !isLockedByOtherDevice && (
        <div style={styles.modalBackdrop} className="menu-modal-backdrop">
          <div style={styles.modalContent} className="menu-modal-content">
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Table {tableNumber || ""} Registration ({floor.toUpperCase()})</h3>
              {(isRegistered || tableNumber) && (
                <button onClick={() => setShowRegisterModal(false)} style={styles.closeModalBtn}>×</button>
              )}
            </div>
            
            <p style={styles.modalDesc}>
              Enter customer details specifically for Table {tableNumber || ""} ({floor.toUpperCase()}) to send KOTs.
            </p>

            <form onSubmit={handleRegister} style={styles.modalForm}>
              <div style={styles.formGroup}>
                <label style={styles.formLabelText}>Your Full Name *</label>
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="First and Last Name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  style={styles.formTextInput}
                  required
                />
                {errors.name && <p style={styles.errorLabel}>{errors.name}</p>}
              </div>

              <div style={styles.formGroup}>
                <label style={styles.formLabelText}>Mobile Number *</label>
                <input
                  type="tel"
                  autoComplete="off"
                  maxLength={10}
                  placeholder="10-digit Mobile Number"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value.replace(/\D/g, ""))}
                  style={styles.formTextInput}
                  required
                />
                {errors.mobile && <p style={styles.errorLabel}>{errors.mobile}</p>}
              </div>

              <button type="submit" style={styles.modalSubmitBtn}>
                Save & Proceed to Order
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ADD NEW TABLE MODAL (Waiter Tablet Quick Open) */}
      {showAddTableModal && (
        <div style={styles.modalBackdrop} className="menu-modal-backdrop" onClick={() => setShowAddTableModal(false)}>
          <div style={styles.modalContent} className="menu-modal-content" onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Open / Add Table</h3>
              <button type="button" onClick={() => setShowAddTableModal(false)} style={styles.closeModalBtn}>×</button>
            </div>
            <p style={styles.modalDesc}>
              Select floor and enter Table Number. Customer Name &amp; Mobile will be asked for the new table.
            </p>
            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              {[
                { id: "maaistaa", label: "Maaistaa" },
                { id: "club", label: "Club" },
                { id: "rooftop", label: "Rooftop" }
              ].map(fl => (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => setNewTableFloor(fl.id)}
                  style={{
                    flex: 1,
                    padding: "8px 6px",
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: "pointer",
                    border: newTableFloor === fl.id ? "1.5px solid #f59e0b" : "1px solid #d1d5db",
                    background: newTableFloor === fl.id ? "#f59e0b" : "#f9fafb",
                    color: newTableFloor === fl.id ? "#000" : "#374151"
                  }}
                >
                  {fl.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const num = parseInt(newTableInput, 10);
                if (!num || num < 1 || num > 200) {
                  setAddTableError("Enter a valid table number (1 - 200)");
                  return;
                }
                setCheckingAddTable(true);
                setAddTableError("");
                try {
                  const statusRes = await fetch(`/api/pos/table-status?table=${num}&floor=${encodeURIComponent(newTableFloor)}`, { cache: "no-store" });
                  const statusData = await statusRes.json().catch(() => ({}));
                  const tbl = statusData?.table;
                  const sameDevice = tbl?.deviceId && deviceId && tbl.deviceId === deviceId;
                  const sameCustomerLocal = (() => {
                    if (tbl?.deviceId && deviceId && tbl.deviceId !== deviceId) return false;
                    try {
                      const localMob = localStorage.getItem(`humtum_cust_mobile_${newTableFloor}_t${num}`);
                      return !!(localMob && tbl?.customerMobile && localMob === tbl.customerMobile);
                    } catch { return false; }
                  })();
                  if (statusData?.success && tbl?.status === "busy" && !sameDevice && !sameCustomerLocal) {
                    setAddTableError(`Table ${num} (${newTableFloor.toUpperCase()}) is already busy${tbl.waiterName ? ` with ${tbl.waiterName}` : ""} on another device.`);
                    setCheckingAddTable(false);
                    return;
                  }
                } catch {}
                setCheckingAddTable(false);
                setShowAddTableModal(false);
                setAddTableError("");
                router.push(`/menu?table=${num}&floor=${encodeURIComponent(newTableFloor)}&fresh=1`);
              }}
              style={styles.modalForm}
            >
              <div style={styles.formGroup}>
                <label style={styles.formLabelText}>Table Number *</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  autoFocus
                  placeholder="Enter table number (e.g. 5)"
                  value={newTableInput}
                  onChange={(e) => { setNewTableInput(e.target.value); setAddTableError(""); }}
                  style={styles.formTextInput}
                  required
                />
                {addTableError && <p style={styles.errorLabel}>{addTableError}</p>}
              </div>
              <button type="submit" disabled={checkingAddTable} style={styles.modalSubmitBtn}>
                {checkingAddTable ? "Checking Table..." : "Open Table & Enter Customer Details"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ORDER PLACED SUCCESS CARD */}
      {orderSuccess && (
        <div style={styles.successOverlay}>
          <div style={styles.successOverlayCard}>
            <div style={styles.checkCircle}>✓</div>
            <h3 style={styles.successTitleText}>KOT Sent Successfully</h3>
            <p style={styles.successBodyText}>
              Your order has been sent to the kitchen &amp; bar print queues. Table {tableNumber} is now active.
            </p>
          </div>
        </div>
      )}

      {/* KITCHEN PREPARED POPUP NOTIFICATION FOR WAITER */}
      {preparedPopup && (
        <div style={{
          position: "fixed",
          top: 16,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 9999,
          width: "min(92vw, 440px)",
          background: "#064e3b",
          border: "2px solid #10b981",
          borderRadius: 14,
          padding: "14px 16px",
          color: "#fff",
          boxShadow: "0 12px 32px rgba(0,0,0,0.45)"
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 900, color: "#6ee7b7", textTransform: "uppercase", letterSpacing: 0.6 }}>
                ✓ {preparedPopup.itemOnly ? "Item Prepared in Kitchen" : "Order Prepared in Kitchen"}
              </div>
              <div style={{ fontSize: 16, fontWeight: 900, marginTop: 3 }}>
                TABLE {preparedPopup.displayTableNo || preparedPopup.tableNo} ({String(preparedPopup.floor || "club").toUpperCase()}) · {preparedPopup.kotNo}
              </div>
              <div style={{ fontSize: 12, color: "#d1fae5", marginTop: 4 }}>
                {(preparedPopup.items || []).map(i => `${i.name} ×${i.quantity}`).join(", ")}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPreparedPopup(null)}
              style={{ background: "none", border: "none", color: "#a7f3d0", fontSize: 18, cursor: "pointer", fontWeight: 900 }}
            >
              ×
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button
              type="button"
              onClick={() => {
                setPreparedPopup(null);
                fetchWaiterKots(waiterAuth?.name);
                setShowWaiterKotsModal(true);
              }}
              style={{ flex: 1, padding: "7px 10px", borderRadius: 8, border: "none", background: "#10b981", color: "#000", fontWeight: 900, fontSize: 12, cursor: "pointer" }}
            >
              View All My KOTs
            </button>
            <button
              type="button"
              onClick={() => setPreparedPopup(null)}
              style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* STAFF HAMBURGER MENU MODAL */}
      {showStaffMenu && (
        <div style={styles.modalBackdrop} className="menu-modal-backdrop" onClick={() => setShowStaffMenu(false)}>
          <div
            style={{ ...styles.modalContent, maxWidth: 360, width: "92%" }}
            className="menu-modal-content"
            onClick={e => e.stopPropagation()}
          >
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Staff Profile</h3>
              <button type="button" onClick={() => setShowStaffMenu(false)} style={styles.closeModalBtn}>×</button>
            </div>
            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 900, color: "#0f172a" }}>👤 {waiterAuth.name}</div>
              <div style={{ fontSize: 12.5, color: "#475569", marginTop: 4 }}>
                Username: <strong>@{waiterAuth.username}</strong>
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 2, textTransform: "uppercase", fontWeight: 700 }}>
                Role: {waiterAuth.role || "staff"}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <button
                type="button"
                onClick={() => {
                  setShowStaffMenu(false);
                  fetchWaiterKots(waiterAuth.name);
                  setShowWaiterKotsModal(true);
                }}
                style={{
                  width: "100%", padding: "11px 14px", borderRadius: 10, border: "1px solid #cbd5e1",
                  background: "#f1f5f9", color: "#0f172a", fontWeight: 800, fontSize: 13.5, cursor: "pointer"
                }}
              >
                View My KOTs ({waiterKots.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowStaffMenu(false);
                  handleWaiterLogout();
                }}
                style={{
                  width: "100%", padding: "11px 14px", borderRadius: 10, border: "none",
                  background: "#dc2626", color: "#ffffff", fontWeight: 900, fontSize: 13.5, cursor: "pointer"
                }}
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COMMON WAITER KOTs MODAL (ALL TABLES) */}
      {showWaiterKotsModal && (
        <div style={styles.modalBackdrop} className="menu-modal-backdrop" onClick={() => setShowWaiterKotsModal(false)}>
          <div
            style={{ ...styles.modalContent, maxWidth: 540, width: "94%", maxHeight: "86vh", display: "flex", flexDirection: "column" }}
            className="menu-modal-content"
            onClick={e => e.stopPropagation()}
          >
            <div style={styles.modalHeader}>
              <div>
                <h3 style={styles.modalTitle}>My KOTs (All Tables)</h3>
                <div style={{ fontSize: 12, color: "#475569", marginTop: 2, fontWeight: 600 }}>
                  Waiter: {waiterAuth?.name} · Live kitchen status
                </div>
              </div>
              <button type="button" onClick={() => setShowWaiterKotsModal(false)} style={styles.closeModalBtn}>×</button>
            </div>

            <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
              {[
                { id: "all", label: `All (${waiterKots.length})` },
                { id: "active", label: `Pending (${waiterKots.filter(k => ["PENDING", "PREPARING"].includes(k.status)).length})` },
                { id: "prepared", label: `Prepared (${waiterKots.filter(k => k.status === "READY").length})` },
              ].map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWaiterKotFilter(t.id)}
                  style={{
                    padding: "6px 11px",
                    borderRadius: 8,
                    border: waiterKotFilter === t.id ? "1.5px solid #b45309" : "1px solid #cbd5e1",
                    background: waiterKotFilter === t.id ? "#fef3c7" : "#f8fafc",
                    color: waiterKotFilter === t.id ? "#92400e" : "#334155",
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => fetchWaiterKots(waiterAuth?.name)}
                style={{ marginLeft: "auto", padding: "6px 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#f8fafc", color: "#334155", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}
              >
                ↻ Refresh
              </button>
            </div>

            <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, paddingRight: 2 }}>
              {waiterKotsLoading ? (
                <div style={{ textAlign: "center", padding: 30, color: "#475569", fontSize: 13, fontWeight: 600 }}>Loading your KOTs...</div>
              ) : (() => {
                const filtered = waiterKots.filter(k => {
                  if (waiterKotFilter === "active") return ["PENDING", "PREPARING"].includes(k.status);
                  if (waiterKotFilter === "prepared") return k.status === "READY";
                  return true;
                });
                if (filtered.length === 0) {
                  return <div style={{ textAlign: "center", padding: 30, color: "#475569", fontSize: 13, fontWeight: 600 }}>No KOTs found in this filter.</div>;
                }
                return filtered.map(k => {
                  const st = k.status || "PENDING";
                  const badge = {
                    PENDING: { text: "PENDING", bg: "#fef3c7", color: "#92400e" },
                    PREPARING: { text: "PREPARING", bg: "#e0f2fe", color: "#0369a1" },
                    READY: { text: "PREPARED ✓", bg: "#d1fae5", color: "#065f46" },
                    SERVED: { text: "SERVED", bg: "#f3e8ff", color: "#6b21a8" },
                    COMPLETED: { text: "COMPLETED", bg: "#e2e8f0", color: "#334155" },
                  }[st] || { text: st, bg: "#e2e8f0", color: "#334155" };
                  const prepText = k.prepDurationSec != null
                    ? (k.prepDurationSec < 60 ? `${k.prepDurationSec}s` : `${Math.floor(k.prepDurationSec / 60)}m ${k.prepDurationSec % 60}s`)
                    : null;

                  return (
                    <div key={k._id} style={{
                      background: st === "READY" ? "#f0fdf4" : "#f8fafc",
                      border: st === "READY" ? "1.5px solid #10b981" : "1px solid #cbd5e1",
                      borderRadius: 10,
                      padding: 12
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                        <div style={{ fontWeight: 900, fontSize: 13.5, color: "#0f172a" }}>
                          TABLE {k.displayTableNo || k.tableNo} ({String(k.floor || "club").toUpperCase()}) · <span style={{ color: "#b45309" }}>{k.kotNo}</span>
                        </div>
                        <span style={{ padding: "3px 8px", borderRadius: 6, fontSize: 10.5, fontWeight: 900, background: badge.bg, color: badge.color }}>
                          {badge.text}
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: "#475569", fontWeight: 600, marginBottom: 8, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                        <span>👤 {k.waiterName || waiterAuth?.name}</span>
                        <span>
                          {new Date(k.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true })}
                          {prepText ? ` · Prep: ${prepText}` : ""}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {(k.items || []).map((it, idx) => (
                          <span key={idx} style={{
                            background: it.prepared ? "#d1fae5" : "#e2e8f0",
                            border: it.prepared ? "1px solid #10b981" : "1px solid #cbd5e1",
                            borderRadius: 6,
                            padding: "4px 8px",
                            fontSize: 11.5,
                            color: it.prepared ? "#065f46" : "#1e293b",
                            fontWeight: 700
                          }}>
                            {it.prepared ? "✓ " : ""}{it.name} ×{it.quantity}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION BAR */}
      <nav style={styles.bottomNav} className="menu-bottom-nav">
        <button
          onClick={() => {
            setActiveTab("kitchen");
            setSelectedSubCategory("all");
            setDietFilter("all");
          }}
          style={styles.navItem}
          className={activeTab === "kitchen" ? "active-tab-nav" : ""}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#666666" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"></path>
            <path d="M7 2v20"></path>
            <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"></path>
          </svg>
          <span style={styles.navLabel}>Food</span>
        </button>

        <button
          onClick={() => {
            setActiveTab("bar");
            setSelectedSubCategory("all");
            setDietFilter("all");
          }}
          style={styles.navItem}
          className={activeTab === "bar" ? "active-tab-nav" : ""}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#666666" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 2H2v2l10 10v6H8v2h8v-2h-4v-6L22 4z"></path>
          </svg>
          <span style={styles.navLabel}>Drinks</span>
        </button>

        <button
          onClick={() => setActiveTab("cart")}
          style={styles.navItem}
          className={activeTab === "cart" ? "active-tab-nav" : ""}
        >
          <div style={{ position: "relative" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#666666" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="9" cy="21" r="1"></circle>
              <circle cx="20" cy="21" r="1"></circle>
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
            </svg>
            {cartItemsCount > 0 && (
              <span style={styles.badgeCount}>{cartItemsCount}</span>
            )}
          </div>
          <span style={styles.navLabel}>Cart</span>
        </button>

        <button
          onClick={() => setActiveTab("history")}
          style={styles.navItem}
          className={activeTab === "history" ? "active-tab-nav" : ""}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#666666" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="16" y1="13" x2="8" y2="13"></line>
            <line x1="16" y1="17" x2="8" y2="17"></line>
            <polyline points="10 9 9 9 8 9"></polyline>
          </svg>
          <span style={styles.navLabel}>Orders</span>
        </button>

        <button
          type="button"
          onClick={() => {
            fetchWaiterKots(waiterAuth.name);
            setShowWaiterKotsModal(true);
          }}
          style={styles.navItem}
          className={showWaiterKotsModal ? "active-tab-nav" : ""}
        >
          <div style={{ position: "relative" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={waiterKots.some(k => k.status === "READY") ? "#10b981" : "#666666"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 11l3 3L22 4"></path>
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
            </svg>
            {waiterKots.filter(k => k.status === "READY").length > 0 && (
              <span style={{ ...styles.badgeCount, backgroundColor: "#10b981", color: "#000" }}>
                {waiterKots.filter(k => k.status === "READY").length}
              </span>
            )}
          </div>
          <span style={{ ...styles.navLabel, color: waiterKots.some(k => k.status === "READY") ? "#10b981" : undefined }}>My KOTs</span>
        </button>
      </nav>
    </div>
  );
}

// STYLES SYSTEM FOR MOB-MOBILE INTERFACE (Light, Premium, Minimalist Layout)
const styles = {
  root: {
    maxWidth: "500px",
    margin: "0 auto",
    backgroundColor: "#ffffff",
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    position: "relative",
    boxShadow: "0 0 20px rgba(0, 0, 0, 0.05)",
    fontFamily: "var(--font-lato), sans-serif",
    paddingBottom: "80px"
  },
  header: {
    backgroundColor: "#ffffff",
    padding: "16px",
    borderBottom: "1px solid #eeeeee",
    position: "sticky",
    top: 0,
    zIndex: 99
  },
  headerTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center"
  },
  restaurantInfo: {
    display: "flex",
    alignItems: "center",
    gap: "10px"
  },
  logoCircle: {
    width: "36px",
    height: "36px",
    borderRadius: "50%",
    backgroundColor: "#C9A84C",
    color: "#ffffff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: "bold",
    fontSize: "14px"
  },
  brandTitle: {
    margin: 0,
    fontSize: "16px",
    fontWeight: "bold",
    letterSpacing: "1px",
    color: "#333"
  },
  brandSubtitle: {
    margin: 0,
    fontSize: "10px",
    color: "#777",
    textTransform: "uppercase"
  },
  tableBadge: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    backgroundColor: "#f7f6f2",
    border: "1px solid #e0dfd9",
    borderRadius: "6px",
    padding: "4px 10px"
  },
  tableLabel: {
    fontSize: "8px",
    fontWeight: "bold",
    color: "#888888",
    letterSpacing: "0.5px"
  },
  tableNumVal: {
    fontSize: "16px",
    fontWeight: "bold",
    color: "#C9A84C"
  },
  occupiedBanner: {
    backgroundColor: "#fff3cd",
    color: "#856404",
    border: "1px solid #ffeeba",
    padding: "8px 12px",
    borderRadius: "6px",
    fontSize: "11px",
    marginTop: "12px",
    textAlign: "center"
  },
  main: {
    flex: 1,
    padding: "16px"
  },
  searchContainer: {
    marginBottom: "15px"
  },
  searchWrapper: {
    display: "flex",
    alignItems: "center",
    backgroundColor: "#f7f6f2",
    borderRadius: "8px",
    padding: "8px 12px",
    gap: "8px",
    border: "1px solid #eaeaea"
  },
  searchInput: {
    border: "none",
    background: "transparent",
    outline: "none",
    width: "100%",
    fontSize: "14px",
    color: "#333"
  },
  pillsContainer: {
    display: "flex",
    gap: "8px",
    overflowX: "auto",
    paddingBottom: "10px",
    marginBottom: "15px",
    scrollbarWidth: "none",
    msOverflowStyle: "none"
  },
  pill: {
    padding: "6px 14px",
    borderRadius: "20px",
    border: "1px solid #e0e0e0",
    backgroundColor: "#ffffff",
    color: "#666666",
    fontSize: "12px",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "all 0.2s"
  },
  activePill: {
    padding: "6px 14px",
    borderRadius: "20px",
    border: "1px solid #C9A84C",
    backgroundColor: "#C9A84C",
    color: "#ffffff",
    fontSize: "12px",
    fontWeight: "bold",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "all 0.2s"
  },
  dietFilterContainer: {
    display: "flex",
    gap: "8px",
    overflowX: "auto",
    paddingBottom: "8px",
    marginBottom: "15px",
    scrollbarWidth: "none",
    msOverflowStyle: "none"
  },
  dietPill: {
    padding: "5px 12px",
    borderRadius: "15px",
    border: "1px solid #e0e0e0",
    backgroundColor: "#ffffff",
    color: "#666666",
    fontSize: "11px",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "all 0.2s"
  },
  dietPillVeg: {
    padding: "5px 12px",
    borderRadius: "15px",
    border: "1px solid #c3e6cb",
    backgroundColor: "#f4faf5",
    color: "#28a745",
    fontSize: "11px",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "all 0.2s"
  },
  dietPillNonVeg: {
    padding: "5px 12px",
    borderRadius: "15px",
    border: "1px solid #f5c6cb",
    backgroundColor: "#fdf6f6",
    color: "#dc3545",
    fontSize: "11px",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "all 0.2s"
  },
  activeDietPill: {
    padding: "5px 12px",
    borderRadius: "15px",
    border: "1px solid #333333",
    backgroundColor: "#333333",
    color: "#ffffff",
    fontSize: "11px",
    fontWeight: "bold",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "all 0.2s"
  },
  menuList: {
    display: "flex",
    flexDirection: "column",
    gap: "12px"
  },
  menuCard: {
    display: "flex",
    backgroundColor: "#ffffff",
    borderRadius: "10px",
    padding: "14px",
    border: "1px solid #f0efeb",
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.02)",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "15px"
  },
  itemMeta: {
    flex: 1
  },
  vegIndicator: {
    width: "16px",
    height: "16px",
    border: "1px solid #dddddd",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: "6px",
    padding: "2px"
  },
  itemBadge: {
    backgroundColor: "#fff0f0",
    color: "#ff3b30",
    fontSize: "9px",
    fontWeight: "bold",
    padding: "2px 6px",
    borderRadius: "4px",
    display: "inline-block",
    marginBottom: "6px",
    textTransform: "uppercase"
  },
  itemName: {
    margin: "0 0 4px 0",
    fontSize: "15px",
    fontWeight: "bold",
    color: "#222222"
  },
  itemPrice: {
    margin: "0 0 6px 0",
    fontSize: "14px",
    fontWeight: "bold",
    color: "#C9A84C"
  },
  itemDesc: {
    margin: 0,
    fontSize: "12px",
    color: "#777777",
    lineHeight: "1.4"
  },
  stepperWrapper: {
    minWidth: "85px",
    display: "flex",
    justifyContent: "flex-end"
  },
  addBtn: {
    backgroundColor: "#ffffff",
    color: "#C9A84C",
    border: "1px solid #C9A84C",
    borderRadius: "6px",
    padding: "6px 16px",
    fontSize: "12px",
    fontWeight: "bold",
    cursor: "pointer",
    transition: "all 0.2s"
  },
  stepper: {
    display: "flex",
    alignItems: "center",
    backgroundColor: "#C9A84C",
    borderRadius: "6px",
    color: "#ffffff",
    overflow: "hidden"
  },
  stepperBtn: {
    backgroundColor: "transparent",
    border: "none",
    color: "#ffffff",
    width: "28px",
    height: "28px",
    fontSize: "14px",
    fontWeight: "bold",
    cursor: "pointer"
  },
  stepperVal: {
    padding: "0 4px",
    fontSize: "13px",
    fontWeight: "bold",
    minWidth: "16px",
    textAlign: "center"
  },
  floatingCart: {
    position: "fixed",
    bottom: "85px",
    left: "50%",
    transform: "translateX(-50%)",
    width: "calc(100% - 32px)",
    maxWidth: "468px",
    backgroundColor: "#ffffff",
    borderRadius: "10px",
    boxShadow: "0 10px 25px rgba(0, 0, 0, 0.15)",
    border: "1px solid #C9A84C",
    padding: "12px 16px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    zIndex: 98,
    cursor: "pointer"
  },
  floatingCartInfo: {
    display: "flex",
    flexDirection: "column"
  },
  floatingCartCount: {
    fontSize: "12px",
    color: "#666666"
  },
  floatingCartTotal: {
    fontSize: "18px",
    fontWeight: "bold",
    color: "#C9A84C"
  },
  floatingCartBtn: {
    backgroundColor: "#C9A84C",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    padding: "8px 16px",
    fontSize: "13px",
    fontWeight: "bold",
    cursor: "pointer"
  },
  bottomNav: {
    position: "fixed",
    bottom: 0,
    left: "50%",
    transform: "translateX(-50%)",
    width: "100%",
    maxWidth: "500px",
    height: "65px",
    backgroundColor: "#ffffff",
    borderTop: "1px solid #eeeeee",
    display: "flex",
    justifyContent: "space-around",
    alignItems: "center",
    zIndex: 99
  },
  navItem: {
    background: "none",
    border: "none",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    cursor: "pointer",
    color: "#666666",
    padding: "8px 12px",
    transition: "color 0.2s"
  },
  navLabel: {
    fontSize: "10px",
    fontWeight: "500"
  },
  badgeCount: {
    position: "absolute",
    top: "-6px",
    right: "-10px",
    backgroundColor: "#dc3545",
    color: "#ffffff",
    borderRadius: "50%",
    width: "16px",
    height: "16px",
    fontSize: "9px",
    fontWeight: "bold",
    display: "flex",
    alignItems: "center",
    justifyContent: "center"
  },
  cartTabWrapper: {
    animation: "fadeIn 0.3s ease-in-out"
  },
  tabHeading: {
    margin: "0 0 16px 0",
    fontSize: "20px",
    fontWeight: "bold",
    color: "#222"
  },
  emptyCartWrapper: {
    textAlign: "center",
    padding: "40px 20px"
  },
  emptyCartIcon: {
    fontSize: "48px",
    marginBottom: "15px"
  },
  emptyCartText: {
    margin: "0 0 6px 0",
    fontSize: "16px",
    fontWeight: "bold",
    color: "#555"
  },
  emptyCartDesc: {
    margin: "0 0 20px 0",
    fontSize: "13px",
    color: "#888"
  },
  viewMenuBtn: {
    backgroundColor: "#C9A84C",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    padding: "10px 20px",
    fontSize: "13px",
    fontWeight: "bold",
    cursor: "pointer"
  },
  cartList: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    marginBottom: "20px"
  },
  cartItemRow: {
    display: "flex",
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderRadius: "8px",
    padding: "12px",
    border: "1px solid #f0efeb"
  },
  cartItemName: {
    margin: 0,
    fontSize: "14px",
    fontWeight: "bold",
    color: "#333"
  },
  cartItemCategory: {
    fontSize: "9px",
    color: "#999",
    letterSpacing: "0.5px"
  },
  stepperMini: {
    display: "flex",
    alignItems: "center",
    backgroundColor: "#f7f6f2",
    borderRadius: "4px",
    border: "1px solid #eaeaea",
    marginRight: "15px"
  },
  stepperBtnMini: {
    backgroundColor: "transparent",
    border: "none",
    width: "24px",
    height: "24px",
    fontSize: "12px",
    fontWeight: "bold",
    cursor: "pointer"
  },
  stepperValMini: {
    fontSize: "11px",
    fontWeight: "bold",
    minWidth: "14px",
    textAlign: "center"
  },
  cartItemPriceCol: {
    fontSize: "14px",
    fontWeight: "bold",
    color: "#333",
    minWidth: "65px",
    textAlign: "right"
  },
  summaryCard: {
    backgroundColor: "#ffffff",
    border: "1px solid #f0efeb",
    borderRadius: "8px",
    padding: "16px",
    marginBottom: "20px"
  },
  summaryCardHeader: {
    margin: "0 0 12px 0",
    fontSize: "14px",
    fontWeight: "bold",
    color: "#444",
    textTransform: "uppercase",
    letterSpacing: "0.5px"
  },
  customerDetailPill: {
    fontSize: "13px",
    lineHeight: "1.6",
    color: "#333"
  },
  editSessionBtn: {
    backgroundColor: "transparent",
    border: "none",
    color: "#C9A84C",
    fontSize: "12px",
    fontWeight: "bold",
    cursor: "pointer",
    padding: "4px 0",
    marginTop: "6px"
  },
  registerInlineForm: {
    display: "flex",
    flexDirection: "column",
    gap: "12px"
  },
  formGroup: {
    display: "flex",
    flexDirection: "column",
    gap: "4px"
  },
  formLabelText: {
    fontSize: "12px",
    fontWeight: "bold",
    color: "#666"
  },
  formTextInput: {
    border: "1px solid #dddddd",
    borderRadius: "6px",
    padding: "8px 12px",
    fontSize: "13px",
    color: "#333",
    outline: "none"
  },
  saveInfoBtn: {
    backgroundColor: "#C9A84C",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    padding: "10px",
    fontSize: "12px",
    fontWeight: "bold",
    cursor: "pointer"
  },
  errorLabel: {
    color: "#dc3545",
    fontSize: "11px",
    margin: 0
  },
  billDetailsCard: {
    backgroundColor: "#fcfbf9",
    border: "1px solid #eaeae5",
    borderRadius: "8px",
    padding: "16px",
    marginBottom: "20px"
  },
  billDetailsHeader: {
    margin: "0 0 12px 0",
    fontSize: "14px",
    fontWeight: "bold",
    color: "#444",
    textTransform: "uppercase",
    letterSpacing: "0.5px"
  },
  billRow: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "13px",
    color: "#666",
    marginBottom: "6px"
  },
  billHr: {
    border: "none",
    borderTop: "1px solid #eaeae5",
    margin: "12px 0"
  },
  totalOrderSumRow: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "15px",
    fontWeight: "bold",
    color: "#C9A84C"
  },
  totalBillRow: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "15px",
    fontWeight: "bold",
    color: "#222"
  },
  orderSubmitBtn: {
    backgroundColor: "#C9A84C",
    color: "#ffffff",
    border: "none",
    borderRadius: "8px",
    width: "100%",
    padding: "14px",
    fontSize: "15px",
    fontWeight: "bold",
    cursor: "pointer"
  },
  orderError: {
    color: "#dc3545",
    fontSize: "12px",
    textAlign: "center",
    marginBottom: "10px"
  },
  historyTabWrapper: {
    animation: "fadeIn 0.3s ease-in-out"
  },
  orderHeaderCard: {
    backgroundColor: "#ffffff",
    border: "1px solid #C9A84C",
    borderRadius: "8px",
    padding: "14px",
    marginBottom: "15px"
  },
  orderHeaderRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center"
  },
  orderStatusPill: {
    backgroundColor: "#fff8e6",
    color: "#C9A84C",
    fontSize: "11px",
    fontWeight: "bold",
    padding: "3px 8px",
    borderRadius: "12px",
    border: "1px solid #ffeeba"
  },
  historyCardList: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    marginBottom: "20px"
  },
  historyItemRow: {
    display: "flex",
    alignItems: "center",
    backgroundColor: "#ffffff",
    border: "1px solid #f0efeb",
    borderRadius: "8px",
    padding: "12px"
  },
  histItemName: {
    margin: 0,
    fontSize: "14px",
    fontWeight: "bold",
    color: "#333"
  },
  histItemCategory: {
    fontSize: "9px",
    color: "#999",
    letterSpacing: "0.5px"
  },
  histItemQty: {
    fontSize: "12px",
    color: "#666",
    marginRight: "20px"
  },
  histItemPrice: {
    fontSize: "14px",
    fontWeight: "bold",
    color: "#333",
    minWidth: "65px",
    textAlign: "right"
  },
  billWarningPill: {
    backgroundColor: "#f8f9fa",
    color: "#666666",
    fontSize: "11px",
    fontStyle: "italic",
    padding: "10px 14px",
    borderRadius: "6px",
    textAlign: "center",
    border: "1px solid #eaeaea",
    lineHeight: "1.4"
  },
  modalBackdrop: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "center",
    zIndex: 100
  },
  modalContent: {
    width: "100%",
    maxWidth: "500px",
    backgroundColor: "#ffffff",
    borderTopLeftRadius: "16px",
    borderTopRightRadius: "16px",
    padding: "20px",
    boxShadow: "0 -10px 25px rgba(0, 0, 0, 0.1)"
  },
  modalHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "10px"
  },
  modalTitle: {
    margin: 0,
    fontSize: "16px",
    fontWeight: "bold",
    color: "#333"
  },
  closeModalBtn: {
    background: "none",
    border: "none",
    fontSize: "24px",
    cursor: "pointer",
    color: "#999"
  },
  modalDesc: {
    fontSize: "12px",
    color: "#666",
    margin: "0 0 20px 0",
    lineHeight: "1.4"
  },
  modalForm: {
    display: "flex",
    flexDirection: "column",
    gap: "15px"
  },
  modalSubmitBtn: {
    backgroundColor: "#C9A84C",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    padding: "12px",
    fontSize: "14px",
    fontWeight: "bold",
    cursor: "pointer",
    marginTop: "10px"
  },
  successOverlay: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(255, 255, 255, 0.95)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 101,
    padding: "20px"
  },
  successOverlayCard: {
    textAlign: "center"
  },
  checkCircle: {
    width: "60px",
    height: "60px",
    borderRadius: "50%",
    backgroundColor: "#28a745",
    color: "#ffffff",
    fontSize: "30px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    margin: "0 auto 20px auto"
  },
  successTitleText: {
    margin: "0 0 10px 0",
    fontSize: "20px",
    fontWeight: "bold",
    color: "#333"
  },
  successBodyText: {
    margin: 0,
    fontSize: "14px",
    color: "#666",
    lineHeight: "1.5"
  },
  loadingWrapper: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    padding: "60px 0"
  },
  spinner: {
    width: "28px",
    height: "28px",
    border: "3px solid rgba(201, 168, 76, 0.15)",
    borderTop: "3px solid #C9A84C",
    borderRadius: "50%",
    animation: "spin 1s infinite linear"
  },
  loadingText: {
    fontSize: "13px",
    color: "#C9A84C",
    marginTop: "12px"
  },
  emptyWrapper: {
    textAlign: "center",
    padding: "40px 0"
  },
  emptyText: {
    fontSize: "14px",
    color: "#888888"
  },
  legendContainer: {
    display: "flex",
    gap: "20px",
    justifyContent: "center",
    alignItems: "center",
    padding: "10px 14px",
    backgroundColor: "#ffffff",
    borderRadius: "8px",
    border: "1px solid #f0efeb",
    marginBottom: "16px",
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.02)"
  },
  legendItem: {
    display: "flex",
    alignItems: "center",
    gap: "6px"
  },
  legendVegIndicator: {
    width: "14px",
    height: "14px",
    border: "1px solid #dddddd",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "2px"
  },
  legendText: {
    fontSize: "12px",
    fontWeight: "bold",
    color: "#555555"
  }
};

export default function MobileMenuPage() {
  return (
    <Suspense fallback={
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh", backgroundColor: "#f7f6f2", color: "#C9A84C" }}>
        <p>Loading table menu...</p>
      </div>
    }>
      <MenuContent />
    </Suspense>
  );
}
