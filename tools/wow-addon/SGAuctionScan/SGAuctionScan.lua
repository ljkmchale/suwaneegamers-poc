-- SG Auction Scan: /sgscan at the Auction House, then upload SGAuctionScan.lua on the site.
-- Writes SGAuctionScanDB = { version, realm, faction, scannedAt, scannedBy, items = { [itemId] = { name, qty, low, median } } }
-- Prices are copper per unit, from buyout prices only (auctions without a buyout are ignored).
-- NOT yet tested in-game. The Classic AH API calls below are the standard ones; if a call
-- errors, the message names it.

local frame = CreateFrame("Frame")
local scanning = false

local function median(list)
  table.sort(list)
  local n = #list
  if n == 0 then return 0 end
  if n % 2 == 1 then return list[(n + 1) / 2] end
  return math.floor((list[n / 2] + list[n / 2 + 1]) / 2)
end

local function finishScan()
  scanning = false
  local count = GetNumAuctionItems("list")
  local prices, names, qty = {}, {}, {}
  for i = 1, count do
    local name, _, stack, _, _, _, _, _, _, buyout, _, _, _, _, _, _, itemId = GetAuctionItemInfo("list", i)
    if name and itemId and itemId > 0 and stack and stack > 0 and buyout and buyout > 0 then
      local perUnit = math.floor(buyout / stack)
      prices[itemId] = prices[itemId] or {}
      -- Weight by stack size, capped so one huge stack can't dominate the median.
      for _ = 1, math.min(stack, 20) do table.insert(prices[itemId], perUnit) end
      names[itemId] = name
      qty[itemId] = (qty[itemId] or 0) + stack
    end
  end

  local items, n = {}, 0
  for itemId, list in pairs(prices) do
    table.sort(list)
    items[itemId] = { name = names[itemId], qty = qty[itemId], low = list[1], median = median(list) }
    n = n + 1
  end

  SGAuctionScanDB = {
    version = 1,
    realm = GetRealmName(),
    faction = UnitFactionGroup("player") or "Unknown",
    scannedAt = time(),
    scannedBy = UnitName("player"),
    items = items,
  }
  print("|cff8b5cf6SG Auction Scan:|r saved " .. n .. " items. Type /reload (or log out) to write the file, then upload it on the site.")
end

frame:SetScript("OnEvent", function(_, event)
  if event == "AUCTION_ITEM_LIST_UPDATE" and scanning then
    frame:UnregisterEvent("AUCTION_ITEM_LIST_UPDATE")
    finishScan()
  end
end)

SLASH_SGSCAN1 = "/sgscan"
SlashCmdList["SGSCAN"] = function()
  if not AuctionFrame or not AuctionFrame:IsShown() then
    print("|cff8b5cf6SG Auction Scan:|r open the Auction House first.")
    return
  end
  local canQuery, canMass = CanSendAuctionQuery()
  if not canQuery or not canMass then
    print("|cff8b5cf6SG Auction Scan:|r a full scan isn't available yet. The game allows one about every 15 minutes; try again later.")
    return
  end
  scanning = true
  frame:RegisterEvent("AUCTION_ITEM_LIST_UPDATE")
  print("|cff8b5cf6SG Auction Scan:|r scanning, this can take a few seconds...")
  QueryAuctionItems("", nil, nil, 0, false, 0, true, false, nil)
end
