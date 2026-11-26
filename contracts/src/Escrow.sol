// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Escrow
/// @notice Holds tUSD8 invoices between a buyer and a seller.
/// @dev Supports payment, release, seller refunds, and dispute resolution.
contract Escrow is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Lifecycle of a single invoice.
    enum InvoiceStatus {
        None,
        Created,
        Paid,
        Released,
        Refunded,
        Disputed,
        Expired
    }

    /// @notice On-chain record of one escrowed payment.
    struct Invoice {
        address seller;
        address buyer;
        uint256 amount;
        InvoiceStatus status;
        uint256 createdAt;
        uint256 paidAt;
    }

    /// @notice Maximum allowed payment window. Prevents timestamp addition overflow.
    uint256 public constant MAX_PAYMENT_WINDOW = 365 days;

    /// @notice Maximum allowed confirmation window. Prevents timestamp addition overflow.
    uint256 public constant MAX_CONFIRM_WINDOW = 365 days;

    /// @notice ERC-20 token used for all invoices (e.g. tUSD8). Set once at deploy.
    IERC20 public immutable token;

    /// @notice Designated dispute resolver. Set once at deploy.
    address public immutable resolver;

    /// @notice Unpaid invoices cannot be paid after createdAt + paymentWindow.
    uint256 public immutable paymentWindow;

    /// @notice After paidAt + confirmWindow the seller may claim; refunds and disputes close.
    uint256 public immutable confirmWindow;

    /// @notice Next invoice id to assign. Starts at 1; increment when creating invoices.
    uint256 public nextInvoiceId = 1;

    /// @notice Invoice id => invoice data.
    mapping(uint256 => Invoice) public invoices;

    error ZeroAddress();
    error InvalidTokenAddress();
    error InvalidBuyer();
    error SelfInvoice();
    error InvalidAmount();
    error InvalidInvoice();
    error UnauthorizedPayer();
    error InvalidResolver();
    error InvalidWindow();
    error WindowTooLong();
    error ResolverCannotBeParty();
    error PaymentWindowClosed();
    error PaymentWindowOpen();
    error ConfirmWindowClosed();
    error ConfirmWindowOpen();
    error Unauthorized();
    error UnauthorizedResolver();

    event InvoiceCreated(uint256 indexed invoiceId, address indexed seller, address indexed buyer, uint256 amount);
    event InvoicePaid(uint256 indexed invoiceId, address indexed buyer, uint256 amount);
    event InvoiceReleased(uint256 indexed invoiceId, address indexed seller, uint256 amount);
    event InvoiceRefunded(uint256 indexed invoiceId, address indexed buyer, uint256 amount);
    event InvoiceDisputed(uint256 indexed invoiceId);
    event InvoiceExpired(uint256 indexed invoiceId);

    /// @param token_ ERC-20 token address used by this escrow. Must be a deployed contract.
    /// @param resolver_ Immutable dispute resolver. Must be nonzero.
    /// @param paymentWindow_ Seconds after creation during which the buyer may pay.
    /// @param confirmWindow_ Seconds after payment during which the buyer may confirm,
    /// the seller may refund, or either party may raise a dispute. After this window,
    /// the seller may claim release.
    constructor(address token_, address resolver_, uint256 paymentWindow_, uint256 confirmWindow_) {
        if (token_ == address(0)) revert ZeroAddress();
        if (token_.code.length == 0) revert InvalidTokenAddress();
        if (resolver_ == address(0)) revert InvalidResolver();
        if (paymentWindow_ == 0 || confirmWindow_ == 0) revert InvalidWindow();
        if (paymentWindow_ > MAX_PAYMENT_WINDOW || confirmWindow_ > MAX_CONFIRM_WINDOW) revert WindowTooLong();

        token = IERC20(token_);
        resolver = resolver_;
        paymentWindow = paymentWindow_;
        confirmWindow = confirmWindow_;
    }

    /// @notice Seller creates an invoice for `buyer` to pay `amount` of `token`.
    /// @return invoiceId The id assigned to the new invoice.
    function createInvoice(address buyer, uint256 amount) external returns (uint256 invoiceId) {
        if (buyer == address(0)) revert InvalidBuyer();
        if (buyer == msg.sender) revert SelfInvoice();
        if (amount == 0) revert InvalidAmount();
        if (msg.sender == resolver || buyer == resolver) revert ResolverCannotBeParty();

        invoiceId = nextInvoiceId;
        invoices[invoiceId] = Invoice({
            seller: msg.sender,
            buyer: buyer,
            amount: amount,
            status: InvoiceStatus.Created,
            createdAt: block.timestamp,
            paidAt: 0
        });
        nextInvoiceId = invoiceId + 1;

        emit InvoiceCreated(invoiceId, msg.sender, buyer, amount);
    }

    /// @notice Buyer pays a Created invoice. Tokens move from the buyer to this contract.
    function payInvoice(uint256 invoiceId) external nonReentrant {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Created) revert InvalidInvoice();
        if (msg.sender != invoice.buyer) revert UnauthorizedPayer();
        if (block.timestamp >= invoice.createdAt + paymentWindow) revert PaymentWindowClosed();

        uint256 amount = invoice.amount;
        invoice.status = InvoiceStatus.Paid;
        invoice.paidAt = block.timestamp;

        token.safeTransferFrom(msg.sender, address(this), amount);

        emit InvoicePaid(invoiceId, msg.sender, amount);
    }

    /// @notice Marks an unpaid invoice Expired after the payment window. Anyone may call.
    function expireInvoice(uint256 invoiceId) external {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Created) revert InvalidInvoice();
        if (block.timestamp < invoice.createdAt + paymentWindow) revert PaymentWindowOpen();

        invoice.status = InvoiceStatus.Expired;

        emit InvoiceExpired(invoiceId);
    }

    /// @notice Buyer confirms delivery and releases escrowed tokens to the seller.
    function confirmDelivery(uint256 invoiceId) external nonReentrant {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Paid) revert InvalidInvoice();
        if (msg.sender != invoice.buyer) revert UnauthorizedPayer();

        uint256 amount = invoice.amount;
        address seller = invoice.seller;
        invoice.status = InvoiceStatus.Released;

        token.safeTransfer(seller, amount);

        emit InvoiceReleased(invoiceId, seller, amount);
    }

    /// @notice Seller claims escrowed tokens after the confirmation window. Timeout is not proof of delivery.
    function claimRelease(uint256 invoiceId) external nonReentrant {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Paid) revert InvalidInvoice();
        if (msg.sender != invoice.seller) revert UnauthorizedPayer();
        if (block.timestamp < invoice.paidAt + confirmWindow) revert ConfirmWindowOpen();

        uint256 amount = invoice.amount;
        address seller = invoice.seller;
        invoice.status = InvoiceStatus.Released;

        token.safeTransfer(seller, amount);

        emit InvoiceReleased(invoiceId, seller, amount);
    }

    /// @notice Seller returns escrowed tokens to the buyer before the confirmation deadline.
    function refundBySeller(uint256 invoiceId) external nonReentrant {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Paid) revert InvalidInvoice();
        if (msg.sender != invoice.seller) revert UnauthorizedPayer();
        if (block.timestamp >= invoice.paidAt + confirmWindow) revert ConfirmWindowClosed();

        uint256 amount = invoice.amount;
        address buyer = invoice.buyer;
        invoice.status = InvoiceStatus.Refunded;

        token.safeTransfer(buyer, amount);

        emit InvoiceRefunded(invoiceId, buyer, amount);
    }

    /// @notice Buyer or seller flags a paid invoice for the designated resolver.
    function raiseDispute(uint256 invoiceId) external {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Paid) revert InvalidInvoice();
        if (msg.sender != invoice.buyer && msg.sender != invoice.seller) revert Unauthorized();
        if (block.timestamp >= invoice.paidAt + confirmWindow) revert ConfirmWindowClosed();

        invoice.status = InvoiceStatus.Disputed;

        emit InvoiceDisputed(invoiceId);
    }

    /// @notice Resolver pays escrowed tokens all to the seller or all to the buyer.
    function resolveDispute(uint256 invoiceId, bool releaseToSeller) external nonReentrant {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Disputed) revert InvalidInvoice();
        if (msg.sender != resolver) revert UnauthorizedResolver();

        uint256 amount = invoice.amount;

        if (releaseToSeller) {
            address seller = invoice.seller;
            invoice.status = InvoiceStatus.Released;
            token.safeTransfer(seller, amount);
            emit InvoiceReleased(invoiceId, seller, amount);
        } else {
            address buyer = invoice.buyer;
            invoice.status = InvoiceStatus.Refunded;
            token.safeTransfer(buyer, amount);
            emit InvoiceRefunded(invoiceId, buyer, amount);
        }
    }
}
