/* =========================================================
   MYNTRA PREMIUM MEN'S FASHION
   Complete Functional E-Commerce Website
========================================================= */


/* ================= API LAYER ================= */
/* All data now lives in the SQLite database behind the Node.js API.     */

async function api(path, options = {}) {

    const res = await fetch("/api" + path, {
        method: options.method || "GET",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: options.body ? JSON.stringify(options.body) : undefined
    });

    let data = {};
    try { data = await res.json(); } catch (e) {}

    if (!res.ok) {
        const err = new Error(data.error || "Something went wrong. Please try again.");
        err.status = res.status;
        throw err;
    }

    return data;
}


/* ================= STATE (loaded from database) ================= */

let products = [];      // products table
let cart = [];          // cart_items table   -> [{id, quantity}]
let wishlist = [];      // wishlist_items     -> [productId]
let account = null;     // users table (session)
let orders = [];        // orders + order_items

function applySession(data) {

    account  = data.user || null;
    cart     = data.cart || [];
    wishlist = data.wishlist || [];
    orders   = data.orders || [];

    updateCounts();
    updateProfile();

}

let coupon = null;   // {code, type, value} validated by the server

let selectedPayment = "UPI";

let currentCategory = "ALL";


/* ================= START ================= */

document.addEventListener("DOMContentLoaded", async () => {

    document
        .querySelectorAll(".category-check,.brand-check,.discount-check")
        .forEach(input => {
            input.addEventListener("change", applyFilters);
        });

    document
        .querySelectorAll('input[name="price"]')
        .forEach(input => {
            input.addEventListener("change", applyFilters);
        });

    try {

        const [productData, session] = await Promise.all([
            api("/products"),
            api("/auth/me")
        ]);

        products = productData.products;

        applySession(session);

        renderProducts(products);

        document.getElementById("resultCount").textContent =
            `${products.length} products`;

    } catch (error) {

        document.getElementById("productGrid").innerHTML = `
            <div class="empty">
                <h2>Could not load products</h2>
                <p>Please make sure the server is running (npm start) and refresh.</p>
            </div>`;

    }

});


/* ================= HOME ================= */

function goHome() {

    currentCategory = "ALL";

    document.getElementById("searchInput").value = "";

    document.getElementById("sortSelect").value =
        "recommended";

    clearFilterInputs(false);

    renderProducts(products);

    document.getElementById("resultCount").textContent =
    `${products.length} products`;

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

}


/* ================= CATEGORY ================= */

function showCategory(category) {

    currentCategory = category;

    document.getElementById("searchInput").value = "";

    clearFilterInputs(false);

    const filtered =
        category === "ALL"
            ? products
            : products.filter(
                product => product.category === category
            );

    renderProducts(filtered);

    document.getElementById("resultCount").textContent =
        `${filtered.length} products`;

    document
        .getElementById("products")
        .scrollIntoView({
            behavior: "smooth"
        });

}


/* ================= SEARCH + FILTER ================= */

function applyFilters() {

    let result = [...products];


    /* CATEGORY NAV */

    if (currentCategory !== "ALL") {

        result =
            result.filter(
                product =>
                    product.category === currentCategory
            );

    }


    /* SEARCH */

    const search =
        document
            .getElementById("searchInput")
            .value
            .toLowerCase()
            .trim();

    if (search) {

        result =
            result.filter(product =>

                product.name.toLowerCase().includes(search) ||

                product.brand.toLowerCase().includes(search) ||

                product.category.toLowerCase().includes(search)

            );

    }


    /* CATEGORY CHECKBOXES */

    const categories =
        [...document.querySelectorAll(".category-check:checked")]
            .map(input => input.value);

    if (categories.length) {

        result =
            result.filter(
                product =>
                    categories.includes(product.category)
            );

    }


    /* BRANDS */

    const brands =
        [...document.querySelectorAll(".brand-check:checked")]
            .map(input => input.value);

    if (brands.length) {

        result =
            result.filter(
                product =>
                    brands.includes(product.brand)
            );

    }


    /* PRICE */

    const price =
        document.querySelector(
            'input[name="price"]:checked'
        )?.value;

    if (price === "under1000") {

        result =
            result.filter(
                product => product.price < 1000
            );

    }

    if (price === "1000to2000") {

        result =
            result.filter(
                product =>
                    product.price >= 1000 &&
                    product.price <= 2000
            );

    }

    if (price === "above2000") {

        result =
            result.filter(
                product => product.price > 2000
            );

    }


    /* DISCOUNT */

    const discounts =
        [...document.querySelectorAll(".discount-check:checked")]
            .map(input => Number(input.value));

    if (discounts.length) {

        const minimum =
            Math.max(...discounts);

        result =
            result.filter(
                product => product.discount >= minimum
            );

    }


    /* SORT */

    const sort =
        document.getElementById("sortSelect").value;

    if (sort === "low") {

        result.sort(
            (a,b) => a.price - b.price
        );

    }

    if (sort === "high") {

        result.sort(
            (a,b) => b.price - a.price
        );

    }

    if (sort === "rating") {

        result.sort(
            (a,b) => b.rating - a.rating
        );

    }

    if (sort === "discount") {

        result.sort(
            (a,b) => b.discount - a.discount
        );

    }

    if (sort === "popular") {

        result.sort(
            (a,b) => b.popularity - a.popularity
        );

    }

    if (sort === "new") {

        result.sort(
            (a,b) => Number(b.isNew) - Number(a.isNew)
        );

    }


    renderProducts(result);

    document.getElementById("resultCount").textContent =
        `${result.length} product${result.length !== 1 ? "s" : ""}`;

}


/* ================= RENDER ================= */

function renderProducts(list) {

    const grid =
        document.getElementById("productGrid");

    if (!list.length) {

        grid.innerHTML = `

            <div class="empty">

                <h2>No products found</h2>

                <p>
                    Try changing your search or filters.
                </p>

                <button
                    class="full-btn"
                    onclick="clearFilters()"
                >
                    CLEAR FILTERS
                </button>

            </div>

        `;

        return;

    }


    grid.innerHTML =
        list.map(product => {

            const liked =
                wishlist.includes(product.id);

            return `

                <article
                    class="product-card"
                    onclick="openProduct(${product.id})"
                >

                    <div class="product-image-wrap">

                        <img
                            class="product-image"
                            src="${product.image}"
                            alt="${product.name}"
                            onerror="
                                this.src='https://via.placeholder.com/600x800?text=Fashion'
                            "
                        >

                        <button
                            class="wishlist ${liked ? "active" : ""}"
                            onclick="
                                event.stopPropagation();
                                toggleWishlist(${product.id});
                            "
                        >
                            ${liked ? "♥" : "♡"}
                        </button>

                        <button
                            class="quick-add"
                            onclick="
                                event.stopPropagation();
                                addToCart(${product.id});
                            "
                        >
                            ADD TO BAG
                        </button>

                    </div>


                    <div class="product-info">

                        <div class="product-brand">
                            ${product.brand}
                        </div>

                        <div class="product-name">
                            ${product.name}
                        </div>

                        <div class="rating">
                            ★ ${product.rating} | ${product.reviews}
                        </div>

                        <div class="price">

                            ₹${product.price.toLocaleString()}

                            <del>
                                ₹${product.oldPrice.toLocaleString()}
                            </del>

                            <span class="discount">
                                (${product.discount}% OFF)
                            </span>

                        </div>

                    </div>

                </article>

            `;

        }).join("");

}


/* ================= PRODUCT DETAILS ================= */

function openProduct(id) {

    const product =
        products.find(p => p.id === id);

    if (!product) return;

    openModal(`

        <div class="product-detail">

            <img
                class="product-detail-image"
                src="${product.image}"
                alt="${product.name}"
            >

            <div class="product-detail-info">

                <div class="brand">
                    ${product.brand}
                </div>

                <h2>
                    ${product.name}
                </h2>

                <div class="detail-rating">
                    ★ ${product.rating}
                    &nbsp; | &nbsp;
                    ${product.reviews} Ratings
                </div>

                <div class="detail-price">

                    ₹${product.price.toLocaleString()}

                    <del>
                        ₹${product.oldPrice.toLocaleString()}
                    </del>

                    <span class="detail-discount">
                        ${product.discount}% OFF
                    </span>

                </div>


                <div class="size-title">
                    SELECT SIZE
                </div>

                <div class="sizes">

                    <button class="size" onclick="selectSize(this)">
                        S
                    </button>

                    <button class="size selected" onclick="selectSize(this)">
                        M
                    </button>

                    <button class="size" onclick="selectSize(this)">
                        L
                    </button>

                    <button class="size" onclick="selectSize(this)">
                        XL
                    </button>

                    <button class="size" onclick="selectSize(this)">
                        XXL
                    </button>

                </div>


                <button
                    class="full-btn"
                    style="margin-top:28px;"
                    onclick="addToCart(${product.id});closeModal();"
                >
                    ADD TO BAG
                </button>


                <button
                    class="full-btn"
                    style="
                        margin-top:10px;
                        background:#282c3f;
                    "
                    onclick="toggleWishlist(${product.id})"
                >
                    ♡ WISHLIST
                </button>


                <div
                    class="checkout-section"
                    style="margin-top:25px;"
                >

                    <h3>DELIVERY DETAILS</h3>

                    <p style="font-size:11px;color:#777;">
                        🚚 Free delivery on orders above ₹999
                    </p>

                    <p style="font-size:11px;color:#777;margin-top:8px;">
                        ↩ Easy 7 day returns
                    </p>

                    <p style="font-size:11px;color:#777;margin-top:8px;">
                        ✓ 100% original product
                    </p>

                </div>

            </div>

        </div>

    `);

}


function selectSize(button) {

    document
        .querySelectorAll(".size")
        .forEach(item =>
            item.classList.remove("selected")
        );

    button.classList.add("selected");

}


/* ================= LOGIN ================= */

function isLoggedIn() {

    return account !== null;

}


function openAccount() {

    if (isLoggedIn()) {

        showAccount();

    } else {

        showLogin();

    }

}


function showLogin() {

    openModal(`

        <div class="auth">

            <div class="logo">

                <div class="logo-mark"></div>

                <span class="logo-text">
                    myntra
                </span>

            </div>

            <h2>Welcome back</h2>

            <p class="auth-subtitle">
                Login to continue your fashion journey.
            </p>


            <div class="tabs">

                <button
                    class="active"
                    onclick="showLogin()"
                >
                    LOGIN
                </button>

                <button
                    onclick="showRegister()"
                >
                    REGISTER
                </button>

            </div>


            <form onsubmit="loginUser(event)">

                <div class="form-group">

                    <label>EMAIL OR MOBILE</label>

                    <input
                        id="loginEmail"
                        required
                        placeholder="Enter email or mobile"
                    >

                </div>


                <div class="form-group">

                    <label>PASSWORD</label>

                    <input
                        id="loginPassword"
                        type="password"
                        required
                        placeholder="Enter password"
                    >

                </div>


                <button class="full-btn">
                    LOGIN SECURELY
                </button>

            </form>


            <p style="
                text-align:center;
                color:#888;
                font-size:11px;
                margin-top:20px;
            ">

                New to myntra?

                <span
                    onclick="showRegister()"
                    style="
                        color:#ff3f6c;
                        font-weight:800;
                        cursor:pointer;
                    "
                >
                    Create account
                </span>

            </p>

        </div>

    `);

}


function showRegister() {

    openModal(`

        <div class="auth">

            <div class="logo">

                <div class="logo-mark"></div>

                <span class="logo-text">
                    myntra
                </span>

            </div>

            <h2>Create your account</h2>

            <p class="auth-subtitle">
                Join us and discover your personal style.
            </p>


            <form onsubmit="registerUser(event)">

                <div class="form-group">

                    <label>FULL NAME</label>

                    <input
                        id="registerName"
                        required
                        placeholder="Your full name"
                    >

                </div>


                <div class="form-group">

                    <label>EMAIL</label>

                    <input
                        id="registerEmail"
                        type="email"
                        required
                        placeholder="you@example.com"
                    >

                </div>


                <div class="form-group">

                    <label>MOBILE NUMBER</label>

                    <input
                        id="registerMobile"
                        type="tel"
                        pattern="[0-9]{10}"
                        required
                        placeholder="10 digit mobile number"
                    >

                </div>


                <div class="form-group">

                    <label>PASSWORD</label>

                    <input
                        id="registerPassword"
                        type="password"
                        minlength="6"
                        required
                        placeholder="Minimum 6 characters"
                    >

                </div>


                <button class="full-btn">
                    CREATE ACCOUNT
                </button>

            </form>


            <p style="
                text-align:center;
                color:#888;
                font-size:11px;
                margin-top:20px;
            ">

                Already registered?

                <span
                    onclick="showLogin()"
                    style="
                        color:#ff3f6c;
                        font-weight:800;
                        cursor:pointer;
                    "
                >
                    Login
                </span>

            </p>

        </div>

    `);

}


async function registerUser(event) {

    event.preventDefault();

    try {

        const data = await api("/auth/register", {
            method: "POST",
            body: {
                name: document.getElementById("registerName").value,
                email: document.getElementById("registerEmail").value,
                mobile: document.getElementById("registerMobile").value,
                password: document.getElementById("registerPassword").value
            }
        });

        // fresh account: load its (empty) cart / wishlist / orders
        applySession({ ...(await api("/auth/me")), user: data.user });

        showSuccess(
            "Account Created Successfully",
            `Welcome to myntra, ${account.name}.`
        );

    } catch (error) {

        alert(error.message);

    }

}


async function loginUser(event) {

    event.preventDefault();

    try {

        await api("/auth/login", {
            method: "POST",
            body: {
                identifier: document.getElementById("loginEmail").value,
                password: document.getElementById("loginPassword").value
            }
        });

        applySession(await api("/auth/me"));

        showSuccess(
            "Successfully Logged In",
            `Welcome back, ${account.name}.`
        );

        applyFilters();

    } catch (error) {

        alert(error.message);

        if (error.status === 401 &&
            error.message.startsWith("No account")) {
            showRegister();
        }

    }

}


function updateProfile() {

    document.getElementById("profileLabel").textContent =
        account ? "Account" : "Profile";

}


function showAccount() {

    openModal(`

        <div class="auth">

            <div class="logo">

                <div class="logo-mark"></div>

                <span class="logo-text">
                    myntra
                </span>

            </div>

            <h2>Hello, ${account.name}</h2>

            <p class="auth-subtitle">
                ${account.email}
            </p>


            <div class="checkout-section">

                <h3>ACCOUNT DETAILS</h3>

                <p style="font-size:11px;margin:8px 0;">
                    <strong>Name:</strong>
                    ${account.name}
                </p>

                <p style="font-size:11px;margin:8px 0;">
                    <strong>Email:</strong>
                    ${account.email}
                </p>

                <p style="font-size:11px;margin:8px 0;">
                    <strong>Mobile:</strong>
                    ${account.mobile}
                </p>

            </div>


            <button
                class="full-btn"
                onclick="openOrders()"
            >
                MY ORDERS
            </button>


            <button
                class="full-btn"
                style="
                    margin-top:10px;
                    background:#282c3f;
                "
                onclick="logout()"
            >
                LOGOUT
            </button>

        </div>

    `);

}


async function logout() {

    try { await api("/auth/logout", { method: "POST" }); } catch (e) {}

    coupon = null;

    applySession({});

    applyFilters();

    showSuccess(
        "Logged Out",
        "You have been successfully logged out."
    );

}


/* ================= WISHLIST ================= */

async function toggleWishlist(id) {

    if (!isLoggedIn()) {

        loginRequired(
            "Please login to save products to your wishlist."
        );

        return;

    }

    try {

        const data = await api("/wishlist/toggle", {
            method: "POST",
            body: { productId: id }
        });

        wishlist = data.wishlist;

        showToast(
            data.added
                ? "Added to wishlist"
                : "Removed from wishlist"
        );

        updateCounts();

        applyFilters();

    } catch (error) {

        showToast(error.message);

    }

}


function openWishlist() {

    if (!isLoggedIn()) {

        loginRequired(
            "Please login to view your wishlist."
        );

        return;

    }


    const items =
        wishlist
            .map(id =>
                products.find(product =>
                    product.id === id
                )
            )
            .filter(Boolean);


    openModal(`

        <div class="bag">

            <h2>My Wishlist</h2>

            <p style="
                color:#888;
                font-size:11px;
                margin-top:7px;
            ">
                Your saved styles
            </p>


            ${
                items.length

                ?

                items.map(product => `

                    <div class="bag-item">

                        <img
                            src="${product.image}"
                            alt="${product.name}"
                        >

                        <div class="bag-details">

                            <h4>
                                ${product.brand}
                            </h4>

                            <p>
                                ${product.name}
                            </p>

                            <div class="bag-price">
                                ₹${product.price.toLocaleString()}
                            </div>

                            <button
                                class="full-btn"
                                style="
                                    margin-top:12px;
                                    width:auto;
                                    padding:10px 15px;
                                "
                                onclick="
                                    addToCart(${product.id});
                                    openWishlist();
                                "
                            >
                                MOVE TO BAG
                            </button>

                        </div>

                    </div>

                `).join("")

                :

                `

                    <div class="empty">

                        <h2>Your wishlist is empty</h2>

                        <p>
                            Save products you love here.
                        </p>

                        <button
                            class="full-btn"
                            onclick="
                                closeModal();
                                scrollToProducts();
                            "
                        >
                            EXPLORE PRODUCTS
                        </button>

                    </div>

                `

            }

        </div>

    `);

}


/* ================= BAG ================= */

async function addToCart(id) {

    if (!isLoggedIn()) {

        loginRequired(
            "Please login before adding products to your bag."
        );

        return;

    }

    try {

        const data = await api("/cart", {
            method: "POST",
            body: { productId: id, quantity: 1 }
        });

        cart = data.cart;

        updateCounts();

        showToast("Added to bag");

    } catch (error) {

        showToast(error.message);

    }

}


function openBag() {

    if (!isLoggedIn()) {

        loginRequired(
            "Please login to access your shopping bag."
        );

        return;

    }


    renderBag();

}


function renderBag() {

    if (!cart.length) {

        openModal(`

            <div class="empty">

                <h2>Your Bag is Empty</h2>

                <p>
                    Discover something you love.
                </p>

                <button
                    class="full-btn"
                    onclick="
                        closeModal();
                        scrollToProducts();
                    "
                >
                    CONTINUE SHOPPING
                </button>

            </div>

        `);

        return;

    }


    const subtotal =
        getSubtotal();

    const discount =
        getDiscount(subtotal);

    const delivery =
        subtotal >= 999 ? 0 : 99;

    const total =
        subtotal - discount + delivery;


    openModal(`

        <div class="bag">

            <h2>Shopping Bag</h2>

            <p style="
                color:#888;
                font-size:11px;
                margin-top:7px;
            ">
                ${getCartCount()} item(s)
            </p>


            <div class="bag-layout">

                <div>

                    ${cart.map(item => {

                        const product =
                            products.find(
                                p => p.id === item.id
                            );

                        return `

                            <div class="bag-item">

                                <img
                                    src="${product.image}"
                                    alt="${product.name}"
                                >

                                <div class="bag-details">

                                    <h4>
                                        ${product.brand}
                                    </h4>

                                    <p>
                                        ${product.name}
                                    </p>

                                    <div class="bag-price">
                                        ₹${product.price.toLocaleString()}
                                    </div>

                                    <div class="quantity">

                                        <button
                                            onclick="
                                                changeQuantity(
                                                    ${product.id},
                                                    -1
                                                )
                                            "
                                        >
                                            −
                                        </button>

                                        <span>
                                            ${item.quantity}
                                        </span>

                                        <button
                                            onclick="
                                                changeQuantity(
                                                    ${product.id},
                                                    1
                                                )
                                            "
                                        >
                                            +
                                        </button>

                                    </div>

                                    <button
                                        class="remove"
                                        onclick="
                                            removeFromCart(
                                                ${product.id}
                                            )
                                        "
                                    >
                                        REMOVE
                                    </button>

                                </div>

                            </div>

                        `;

                    }).join("")}

                </div>


                <div class="summary">

                    <h3>PRICE DETAILS</h3>


                    <div class="summary-row">

                        <span>Subtotal</span>

                        <strong>
                            ₹${subtotal.toLocaleString()}
                        </strong>

                    </div>


                    <div class="summary-row">

                        <span>Discount</span>

                        <strong style="color:#03a685;">
                            − ₹${discount.toLocaleString()}
                        </strong>

                    </div>


                    <div class="summary-row">

                        <span>Delivery</span>

                        <strong>
                            ${
                                delivery === 0
                                ? "FREE"
                                : "₹99"
                            }
                        </strong>

                    </div>


                    <div class="coupon">

                        <input
                            id="couponInput"
                            placeholder="Enter coupon"
                        >

                        <button onclick="applyCoupon()">
                            APPLY
                        </button>

                    </div>


                    <div class="summary-row summary-total">

                        <span>Total</span>

                        <strong>
                            ₹${total.toLocaleString()}
                        </strong>

                    </div>


                    <button
                        class="full-btn"
                        style="margin-top:20px;"
                        onclick="openCheckout()"
                    >
                        PROCEED TO CHECKOUT
                    </button>

                </div>

            </div>

        </div>

    `);

}


/* ================= CART HELPERS ================= */

function getCartCount() {

    return cart.reduce(
        (sum,item) =>
            sum + item.quantity,
        0
    );

}


function updateCounts() {

    document.getElementById("bagCount").textContent =
        getCartCount();

    document.getElementById("wishlistCount").textContent =
        wishlist.length;

}


async function changeQuantity(id, amount) {

    const item =
        cart.find(item => item.id === id);

    if (!item) return;

    try {

        const data = await api("/cart/" + id, {
            method: "PUT",
            body: { quantity: item.quantity + amount }
        });

        cart = data.cart;

    } catch (error) {

        showToast(error.message);

    }

    updateCounts();

    renderBag();

}


async function removeFromCart(id) {

    try {

        const data = await api("/cart/" + id, {
            method: "DELETE"
        });

        cart = data.cart;

    } catch (error) {

        showToast(error.message);

    }

    updateCounts();

    renderBag();

}


function getSubtotal() {

    return cart.reduce(
        (sum,item) => {

            const product =
                products.find(
                    p => p.id === item.id
                );

            return sum +
                product.price * item.quantity;

        },
        0
    );

}


/* ================= COUPONS ================= */

function getDiscount(subtotal) {

    if (!coupon) return 0;

    if (coupon.type === "percent") {

        return Math.round(
            subtotal * coupon.value / 100
        );

    }

    return Math.min(
        coupon.value,
        subtotal
    );

}


async function applyCoupon() {

    const input =
        document.getElementById("couponInput");

    if (!input) return;

    const code =
        input.value.trim().toUpperCase();

    try {

        const data = await api("/coupons/validate", {
            method: "POST",
            body: { code }
        });

        coupon = data.coupon;

        showToast(
            coupon.type === "percent"
                ? `${coupon.value}% discount applied`
                : `₹${coupon.value} discount applied`
        );

        renderBag();

    } catch (error) {

        alert(error.message);

    }

}


/* ================= CHECKOUT ================= */

function openCheckout() {

    const subtotal =
        getSubtotal();

    const discount =
        getDiscount(subtotal);

    const delivery =
        subtotal >= 999 ? 0 : 99;

    const total =
        subtotal - discount + delivery;


    openModal(`

        <div class="checkout">

            <h2>Secure Checkout</h2>


            <div class="checkout-section">

                <h3>
                    1. DELIVERY ADDRESS
                </h3>


                <div class="address-grid">

                    <div class="form-group">

                        <label>FULL NAME</label>

                        <input
                            id="addressName"
                            value="${account.name}"
                            required
                        >

                    </div>


                    <div class="form-group">

                        <label>MOBILE</label>

                        <input
                            id="addressMobile"
                            value="${account.mobile}"
                            required
                        >

                    </div>


                    <div class="form-group">

                        <label>PINCODE</label>

                        <input
                            id="pincode"
                            maxlength="6"
                            placeholder="600001"
                            required
                        >

                    </div>


                    <div class="form-group">

                        <label>CITY</label>

                        <input
                            id="city"
                            placeholder="Chennai"
                            required
                        >

                    </div>

                </div>


                <div class="form-group">

                    <label>FULL ADDRESS</label>

                    <input
                        id="fullAddress"
                        placeholder="House number, street, area"
                        required
                    >

                </div>

            </div>


            <div class="checkout-section">

                <h3>
                    2. PAYMENT METHOD
                </h3>


                <div
                    class="payment selected"
                    onclick="selectPayment('UPI',this)"
                >

                    <input
                        type="radio"
                        name="payment"
                        checked
                    >

                    UPI

                </div>


                <div
                    class="payment"
                    onclick="selectPayment('CARD',this)"
                >

                    <input
                        type="radio"
                        name="payment"
                    >

                    Credit / Debit Card

                </div>


                <div
                    class="payment"
                    onclick="selectPayment('COD',this)"
                >

                    <input
                        type="radio"
                        name="payment"
                    >

                    Cash on Delivery

                </div>


                <div id="paymentDetails">

                    <div class="form-group">

                        <label>UPI ID</label>

                        <input
                            id="upiId"
                            placeholder="yourname@upi"
                        >

                    </div>

                </div>

            </div>


            <div class="checkout-section">

                <h3>
                    3. ORDER SUMMARY
                </h3>


                <div class="summary-row">

                    <span>Subtotal</span>

                    <strong>
                        ₹${subtotal.toLocaleString()}
                    </strong>

                </div>


                <div class="summary-row">

                    <span>Discount</span>

                    <strong style="color:#03a685;">
                        − ₹${discount.toLocaleString()}
                    </strong>

                </div>


                <div class="summary-row">

                    <span>Delivery</span>

                    <strong>
                        ${
                            delivery === 0
                            ? "FREE"
                            : "₹99"
                        }
                    </strong>

                </div>


                <div class="summary-row summary-total">

                    <span>PAYABLE AMOUNT</span>

                    <strong>
                        ₹${total.toLocaleString()}
                    </strong>

                </div>

            </div>


            <button
                class="full-btn"
                onclick="placeOrder()"
            >
                PLACE ORDER · ₹${total.toLocaleString()}
            </button>

        </div>

    `);

}


/* ================= PAYMENT ================= */

function selectPayment(method, element) {

    selectedPayment = method;

    document
        .querySelectorAll(".payment")
        .forEach(item =>
            item.classList.remove("selected")
        );

    element.classList.add("selected");


    const details =
        document.getElementById(
            "paymentDetails"
        );


    if (method === "UPI") {

        details.innerHTML = `

            <div class="form-group">

                <label>UPI ID</label>

                <input
                    id="upiId"
                    placeholder="yourname@upi"
                >

            </div>

        `;

    }


    if (method === "CARD") {

        details.innerHTML = `

            <div class="form-group">

                <label>CARD NUMBER</label>

                <input
                    id="cardNumber"
                    maxlength="19"
                    placeholder="1234 5678 9012 3456"
                >

            </div>


            <div class="address-grid">

                <div class="form-group">

                    <label>EXPIRY</label>

                    <input
                        id="expiry"
                        placeholder="MM/YY"
                    >

                </div>


                <div class="form-group">

                    <label>CVV</label>

                    <input
                        id="cvv"
                        type="password"
                        maxlength="3"
                        placeholder="•••"
                    >

                </div>

            </div>

        `;

    }


    if (method === "COD") {

        details.innerHTML = `

            <p style="
                color:#03a685;
                font-size:11px;
                margin-top:15px;
            ">
                ✓ Pay securely when your order is delivered.
            </p>

        `;

    }

}


/* ================= PLACE ORDER ================= */

async function placeOrder() {

    const pincode =
        document.getElementById("pincode")
            .value.trim();

    const city =
        document.getElementById("city")
            .value.trim();

    const address =
        document.getElementById("fullAddress")
            .value.trim();

    if (
        pincode.length !== 6 ||
        !city ||
        !address
    ) {

        alert(
            "Please complete your delivery address."
        );

        return;

    }

    const paymentDetail = {};

    if (selectedPayment === "UPI") {

        paymentDetail.upiId =
            document.getElementById("upiId")
                ?.value.trim();

        if (!paymentDetail.upiId) {

            alert("Please enter your UPI ID.");

            return;

        }

    }

    if (selectedPayment === "CARD") {

        paymentDetail.cardNumber =
            document.getElementById("cardNumber")
                ?.value.trim();

        paymentDetail.expiry =
            document.getElementById("expiry")
                ?.value.trim();

        paymentDetail.cvv =
            document.getElementById("cvv")
                ?.value.trim();

        if (
            !paymentDetail.cardNumber ||
            !paymentDetail.expiry ||
            !paymentDetail.cvv
        ) {

            alert(
                "Please complete your card details."
            );

            return;

        }

    }

    try {

        // The server re-prices the bag from the database and saves the order.
        const data = await api("/orders", {
            method: "POST",
            body: {
                name: document.getElementById("addressName")?.value,
                mobile: document.getElementById("addressMobile")?.value,
                pincode,
                city,
                address,
                paymentMethod: selectedPayment,
                paymentDetail,
                coupon: coupon ? coupon.code : null
            }
        });

        orders.push(data.order);

        cart = [];

        updateCounts();

        coupon = null;

        showSuccess(
            "Order Placed Successfully",
            `Your order ${data.order.id} has been confirmed.`
        );

    } catch (error) {

        alert(error.message);

    }

}


/* ================= ORDERS ================= */

async function openOrders() {

    if (!isLoggedIn()) {

        loginRequired(
            "Please login to view your orders."
        );

        return;

    }

    try {
        orders = (await api("/orders")).orders;
    } catch (e) {}


    openModal(`

        <div class="bag">

            <h2>My Orders</h2>

            <p style="
                color:#888;
                font-size:11px;
                margin-top:7px;
            ">
                Your order history
            </p>


            ${
                orders.length

                ?

                orders
                    .slice()
                    .reverse()
                    .map(order => `

                        <div
                            class="checkout-section"
                            style="margin-top:20px;"
                        >

                            <h3>
                                ORDER #${order.id}
                            </h3>

                            <p style="
                                color:#888;
                                font-size:10px;
                            ">
                                ${new Date(order.date).toLocaleString()}
                            </p>


                            <div class="summary-row">

                                <span>Payment</span>

                                <strong>
                                    ${order.payment}
                                </strong>

                            </div>


                            <div class="summary-row">

                                <span>Total</span>

                                <strong>
                                    ₹${order.total.toLocaleString()}
                                </strong>

                            </div>


                            <p style="
                                color:#03a685;
                                font-size:10px;
                                margin-top:10px;
                            ">
                                ✓ Order Confirmed
                            </p>

                        </div>

                    `).join("")

                :

                `

                    <div class="empty">

                        <h2>No orders yet</h2>

                        <p>
                            Your orders will appear here.
                        </p>

                    </div>

                `

            }

        </div>

    `);

}


/* ================= CUSTOMER CARE ================= */

function openCustomerCare() {

    openModal(`

        <div class="auth">

            <div class="logo">

                <div class="logo-mark"></div>

                <span class="logo-text">
                    myntra
                </span>

            </div>


            <h2>Customer Care</h2>

            <p class="auth-subtitle">
                We're always here to help.
            </p>


            <div class="checkout-section">

                <h3>ORDER SUPPORT</h3>

                <p style="font-size:11px;color:#777;">
                    Track orders, delivery, returns and refunds.
                </p>

            </div>


            <div class="checkout-section">

                <h3>CONTACT US</h3>

                <p style="font-size:11px;margin:10px 0;">
                    📞 1800-123-4567
                </p>

                <p style="font-size:11px;margin:10px 0;">
                    ✉ support@myntra.example
                </p>

                <p style="font-size:11px;margin:10px 0;">
                    🕘 Available 24 × 7
                </p>

            </div>


            <button
                class="full-btn"
                onclick="closeModal()"
            >
                CLOSE
            </button>

        </div>

    `);

}


/* ================= FILTER CLEAR ================= */

function clearFilterInputs(resetCategory = true) {

    document
        .querySelectorAll(
            ".category-check,.brand-check,.discount-check"
        )
        .forEach(input => {
            input.checked = false;
        });


    document
        .querySelectorAll(
            'input[name="price"]'
        )
        .forEach(input => {
            input.checked = false;
        });


    if (resetCategory) {

        currentCategory = "ALL";

    }

}


function clearFilters() {

    currentCategory = "ALL";

    document.getElementById("searchInput").value = "";

    clearFilterInputs();

    document.getElementById("sortSelect").value =
        "recommended";

    renderProducts(products);

    document.getElementById("resultCount").textContent =
        `${products.length} products`;

}


/* ================= SCROLL ================= */

function scrollToProducts() {

    document
        .getElementById("products")
        .scrollIntoView({
            behavior: "smooth"
        });

}


/* ================= MODAL ================= */

function openModal(content) {

    document.getElementById("modalContent").innerHTML =
        content;

    document
        .getElementById("modalOverlay")
        .classList.add("show");

}


function closeModal() {

    document
        .getElementById("modalOverlay")
        .classList.remove("show");

}


document
    .getElementById("modalOverlay")
    .addEventListener("click", event => {

        if (
            event.target.id === "modalOverlay"
        ) {

            closeModal();

        }

    });


/* ================= LOGIN REQUIRED ================= */

function loginRequired(message) {

    openModal(`

        <div class="success">

            <div class="success-icon">
                !
            </div>

            <h2>
                Login Required
            </h2>

            <p>
                ${message}
            </p>

            <button
                class="full-btn"
                style="margin-top:25px;"
                onclick="showLogin()"
            >
                LOGIN / REGISTER
            </button>

        </div>

    `);

}


/* ================= SUCCESS ================= */

function showSuccess(title, message) {

    openModal(`

        <div class="success">

            <div class="success-icon">
                ✓
            </div>

            <h2>
                ${title}
            </h2>

            <p>
                ${message}
            </p>

            <button
                class="full-btn"
                style="margin-top:25px;"
                onclick="closeModal()"
            >
                CONTINUE SHOPPING
            </button>

        </div>

    `);

}


/* ================= TOAST ================= */

function showToast(message) {

    const old =
        document.querySelector(".toast");

    if (old) old.remove();


    const toast =
        document.createElement("div");

    toast.className = "toast";

    toast.textContent = message;


    Object.assign(
        toast.style,
        {
            position: "fixed",
            bottom: "25px",
            left: "50%",
            transform: "translateX(-50%)",
            background: "#282c3f",
            color: "#fff",
            padding: "13px 22px",
            borderRadius: "4px",
            zIndex: "99999",
            fontSize: "11px",
            fontWeight: "700",
            boxShadow:
                "0 15px 40px rgba(0,0,0,.25)"
        }
    );


    document.body.appendChild(toast);


    setTimeout(() => {

        toast.remove();

    }, 2200);

}